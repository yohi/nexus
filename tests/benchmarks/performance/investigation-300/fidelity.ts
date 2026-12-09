// Nexus #300 investigation (M3): per-key seeding fidelity from runtime cache events.
import { createHash } from 'node:crypto';
import type { RuntimeEvent, RuntimeObserver } from '../../../../src/observability/runtime-observer.js';
import type { OutcomeCollector } from '../outcomes.js';

/** Runtime events carry sha256(cacheKey) as `keyDigest`; see src/observability/embedding-observer.ts. */
export const keyDigest = (key: string): string => createHash('sha256').update(key).digest('hex');

/** Forwards every event to the existing collector and keeps a private copy for per-key analysis. */
export class TeeObserver implements RuntimeObserver {
  readonly events: RuntimeEvent[] = [];
  constructor(private readonly collector: OutcomeCollector) {}
  onEvent(event: RuntimeEvent): void {
    if (event.kind === 'cache_lookup' || event.kind === 'embedding_batch_submitted') this.events.push(event);
    this.collector.onEvent(event);
  }
  captureGrepResults: NonNullable<RuntimeObserver['captureGrepResults']> = (context, matches) =>
    this.collector.captureGrepResults(context, matches);
}

export interface FidelityReport {
  /** Provider-submitted input occurrences (Σ batch entries). */
  readonly submittedOccurrences: number;
  /** Distinct key digests submitted to the provider. */
  readonly submittedUniqueKeys: number;
  readonly missOccurrences: number;
  readonly missUniqueKeys: number;
  readonly l1HitOccurrences: number;
  readonly l2HitOccurrences: number;
  /** Seeded keys that were nevertheless submitted to the provider (must be 0). */
  readonly seededKeysResubmitted: number;
  /** Seeded keys observed as cache misses (must be 0). */
  readonly seededKeysMissed: number;
  /** Seeded keys never looked up during the run (informational; lookup coverage). */
  readonly seededKeysNotLookedUp: number;
  /** Miss keys that never reached the provider (未共有キーの入力欠落; must be 0). */
  readonly missKeysWithoutInput: number;
  /** Provider inputs with no corresponding miss lookup (must be 0). */
  readonly inputKeysWithoutMiss: number;
  /** Expected-unshared target keys that did not reach the provider (must be 0). */
  readonly expectedUnsharedNotSubmitted: number;
  /** Provider keys outside the expected-unshared set (must be 0 for a seeded run). */
  readonly submittedOutsideExpected: number;
  readonly missingIdentity: boolean;
  readonly valid: boolean;
}

export function analyzeFidelity(events: readonly RuntimeEvent[], seededKeys: ReadonlySet<string>,
  expectedUnsharedKeys: ReadonlySet<string>): FidelityReport {
  const seeded = new Set([...seededKeys].map(keyDigest));
  const expected = new Set([...expectedUnsharedKeys].map(keyDigest));
  const missed = new Set<string>();
  const lookedUp = new Set<string>();
  const submitted = new Set<string>();
  let submittedOccurrences = 0; let missOccurrences = 0; let l1 = 0; let l2 = 0; let missingIdentity = false;
  for (const event of events) {
    if (event.kind === 'cache_lookup') {
      const digest = event.input.keyDigest;
      if (event.outcome === 'miss') missOccurrences += 1; else if (event.outcome === 'l1_hit') l1 += 1; else l2 += 1;
      if (digest === undefined) { missingIdentity = true; continue; }
      lookedUp.add(digest);
      if (event.outcome === 'miss') missed.add(digest);
    } else if (event.kind === 'embedding_batch_submitted') {
      for (const entry of event.entries) {
        submittedOccurrences += 1;
        if (entry.keyDigest === undefined) { missingIdentity = true; continue; }
        submitted.add(entry.keyDigest);
      }
    }
  }
  const count = (values: Iterable<string>, predicate: (value: string) => boolean): number => {
    let total = 0; for (const value of values) if (predicate(value)) total += 1; return total;
  };
  const report = {
    submittedOccurrences, submittedUniqueKeys: submitted.size, missOccurrences, missUniqueKeys: missed.size,
    l1HitOccurrences: l1, l2HitOccurrences: l2,
    seededKeysResubmitted: count(submitted, (key) => seeded.has(key)),
    seededKeysMissed: count(missed, (key) => seeded.has(key)),
    seededKeysNotLookedUp: count(seeded, (key) => !lookedUp.has(key)),
    missKeysWithoutInput: count(missed, (key) => !submitted.has(key)),
    inputKeysWithoutMiss: count(submitted, (key) => !missed.has(key)),
    expectedUnsharedNotSubmitted: count(expected, (key) => !submitted.has(key)),
    submittedOutsideExpected: count(submitted, (key) => !expected.has(key)),
    missingIdentity,
  };
  return { ...report, valid: !missingIdentity && report.seededKeysResubmitted === 0 && report.seededKeysMissed === 0 &&
    report.missKeysWithoutInput === 0 && report.inputKeysWithoutMiss === 0 && report.expectedUnsharedNotSubmitted === 0 &&
    report.submittedOutsideExpected === 0 };
}
