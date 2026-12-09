// Nexus #300 investigation harness.
// Unit checks always run (fast, pure). Measurements run only with NEXUS_INVESTIGATION_300=m1|m3 and write to reports/300/.
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RuntimeEvent } from '../../../../src/observability/runtime-observer.js';
import type { Profile } from '../contracts.js';
import { analyzeFidelity, keyDigest } from './fidelity.js';
import { projectCapacity } from './capacity.js';
import { changeLevels, overlapOf, selectModifiedIndices, variantPlan } from './overlap.js';
import { projectedSeconds, runChangedTargetComparison, runOfflineOverlap } from './run.js';

const lookup = (outcome: 'l1_hit' | 'l2_hit' | 'miss', key: string) =>
  ({ kind: 'cache_lookup', outcome, input: { origin: 'legacy', keyDigest: keyDigest(key) } }) as unknown as RuntimeEvent;
const submit = (...keys: string[]) => ({ kind: 'embedding_batch_submitted', batchId: 'b',
  entries: keys.map((key) => ({ origin: 'legacy', keyDigest: keyDigest(key) })) }) as unknown as RuntimeEvent;

describe('Nexus #300 investigation helpers', () => {
  it('selects evenly spaced, distinct, rotated indices', () => {
    expect([...selectModifiedIndices(100, 0.1)]).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90]);
    expect(selectModifiedIndices(100, 0.3).size).toBe(30);
    expect([...selectModifiedIndices(100, 0.1, 1)]).toEqual([1, 11, 21, 31, 41, 51, 61, 71, 81, 91]);
    expect(selectModifiedIndices(20, 0).size).toBe(0);
    expect(() => selectModifiedIndices(10, 1.5)).toThrow(RangeError);
  });

  it('mirrors applyIncrement in the increment plan', () => {
    const plan = variantPlan(5, { kind: 'increment' });
    expect(plan.indices).toEqual([0, 1, 2, 3, 5]);
    expect([...plan.modified]).toEqual([0]);
    expect(changeLevels).toHaveLength(4);
  });

  it('computes overlap, expected unshared keys and union', () => {
    expect(overlapOf('smoke', 'x', new Set(['a', 'b', 'c']), new Set(['b', 'c', 'd', 'e']))).toMatchObject({
      sharedKeys: 2, overlap: 0.5, expectedUnsharedKeys: 2, unionKeys: 5 });
  });

  it('accepts a seeded run whose provider inputs are exactly the unshared misses, counting occurrences separately', () => {
    const report = analyzeFidelity([lookup('l2_hit', 'a'), lookup('miss', 'c'), lookup('miss', 'c'), submit('c'), submit('c')],
      new Set(['a']), new Set(['c']));
    expect(report).toMatchObject({ valid: true, submittedOccurrences: 2, submittedUniqueKeys: 1, missOccurrences: 2 });
  });

  it('flags resubmitted seeded keys, misses without input and inputs without miss', () => {
    const resubmitted = analyzeFidelity([lookup('miss', 'a'), submit('a')], new Set(['a']), new Set());
    expect(resubmitted).toMatchObject({ valid: false, seededKeysResubmitted: 1, seededKeysMissed: 1 });
    const dropped = analyzeFidelity([lookup('miss', 'c')], new Set(), new Set(['c']));
    expect(dropped).toMatchObject({ valid: false, missKeysWithoutInput: 1, expectedUnsharedNotSubmitted: 1 });
    const orphan = analyzeFidelity([submit('d')], new Set(), new Set(['d']));
    expect(orphan).toMatchObject({ valid: false, inputKeysWithoutMiss: 1 });
  });

  it('projects time and capacity as labelled estimates', () => {
    expect(projectedSeconds(323)[0]).toMatchObject({ inputsPerSecond: 3.23, projectedSecondsSaved: 100 });
    expect(projectCapacity(2_500, 128, 1024, 10, 6)).toMatchObject({ estimated: true, payloadBytesPerEntry: 20_000,
      independentPayloadBytes: 200_000, sharedOnlyPayloadBytes: 120_000, coexistencePayloadBytes: 320_000 });
  });
});

const mode = process.env.NEXUS_INVESTIGATION_300;
const reportDir = resolve(process.cwd(), 'reports', '300');
const write = async (name: string, value: unknown) => {
  await mkdir(reportDir, { recursive: true });
  await writeFile(join(reportDir, name), `${JSON.stringify(value, null, 2)}\n`, 'utf8');
};

describe.runIf(mode === 'm1')('Nexus #300 M1 offline overlap', () => {
  it('measures compatible-key overlap within a bounded budget', async () => {
    const signal = AbortSignal.timeout(600_000);
    const reports = [];
    for (const profile of ['smoke', 'small', 'medium', 'large'] as const satisfies readonly Profile[]) {
      reports.push(await runOfflineOverlap(profile, changeLevels, 5, signal));
    }
    await write('m1-offline-overlap.json', { measuredAt: new Date().toISOString(), heapUsedBytes: process.memoryUsage().heapUsed, reports });
  }, 660_000);
});

describe.runIf(mode === 'm3')('Nexus #300 M3/M4 changed-target cold vs seeded', () => {
  it('compares cold and seeded indexing on identical target manifests', async () => {
    const profile = (process.env.NEXUS_INVESTIGATION_300_PROFILE ?? 'small') as Profile;
    const signal = AbortSignal.timeout(1_500_000);
    const comparisons = [];
    for (const [index, level] of changeLevels.entries()) {
      comparisons.push(await runChangedTargetComparison(profile, level, index % 2 === 0, signal));
    }
    await write(`m3-${profile}.json`, { measuredAt: new Date().toISOString(), profile, comparisons });
  }, 1_560_000);
});
