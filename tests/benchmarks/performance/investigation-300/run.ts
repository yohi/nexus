// Nexus #300 investigation orchestration (M1 offline overlap; M3 cold vs seeded on a changed target; M4 capacity).
// Benchmark-only: synthetic 128-dimension provider, owned temporary fixtures, no product code or user storage.
import { applyIncrement, generateFixture, generateFixtureVariant } from '../fixtures.js';
import { createCacheSeedTarget, expectedCacheKeys } from '../cache-seed.js';
import type { CacheSeedEndpoint, CacheSeedTarget } from '../cache-seed.js';
import { createSiblingGitFixture } from '../git-fixture.js';
import { OutcomeCollector } from '../outcomes.js';
import { captureReadiness } from '../readiness.js';
import { createBenchmarkRuntimeFactory } from '../runtime.js';
import { syntheticEmbeddingConfig } from '../synthetic-provider.js';
import { systemClock } from '../clock.js';
import { measureIndexArtifacts } from '../resources.js';
import { profiles } from '../profiles.js';
import type { FixtureManifest, Profile } from '../contracts.js';
import { analyzeFidelity, TeeObserver } from './fidelity.js';
import type { FidelityReport } from './fidelity.js';
import { effectiveCacheKeys, seedKeySet } from './seed.js';
import type { KeySetSeedResult } from './seed.js';
import { measureCacheCapacity } from './capacity.js';
import type { CacheCapacity } from './capacity.js';
import { changeLevelId, cumulativeOf, overlapOf, RecipeDescriber, variantPlan } from './overlap.js';
import type { ChangeLevel, CumulativeResult, OverlapResult } from './overlap.js';

export const providerRates = Object.freeze([
  { provider: 'local_cpu_bge_m3', inputsPerSecond: 3.23, evidence: 'historical_measured_reference' },
  { provider: 'remote_slow', inputsPerSecond: 10, evidence: 'assumption' },
  { provider: 'remote_fast', inputsPerSecond: 100, evidence: 'assumption' },
  { provider: 'remote_very_fast', inputsPerSecond: 1000, evidence: 'assumption' },
] as const);

export function projectedSeconds(avoidedInputs: number) {
  return providerRates.map((rate) => ({ ...rate, projectedSecondsSaved: avoidedInputs / rate.inputsPerSecond }));
}

// ---------------------------------------------------------------- M1

export interface OfflineReport {
  readonly profile: Profile;
  readonly durationMs: number;
  readonly overlaps: readonly OverlapResult[];
  readonly cumulative: readonly CumulativeResult[];
}

export async function runOfflineOverlap(profile: Profile, levels: readonly ChangeLevel[], maxWorktrees: number,
  signal: AbortSignal): Promise<OfflineReport> {
  const started = performance.now();
  const describer = new RecipeDescriber(profile, signal);
  const fileCount = profiles[profile].files;
  const source = await describer.keysFor(variantPlan(fileCount, { kind: 'none' }), syntheticEmbeddingConfig);
  const overlaps: OverlapResult[] = [];
  for (const level of levels) {
    const target = await describer.keysFor(variantPlan(fileCount, level), syntheticEmbeddingConfig);
    overlaps.push(overlapOf(profile, changeLevelId(level), source, target));
  }
  const cumulative: CumulativeResult[] = [];
  for (const level of levels.filter((candidate) => candidate.kind !== 'increment')) {
    for (let worktrees = 2; worktrees <= maxWorktrees; worktrees += 1) {
      cumulative.push(await cumulativeOf(describer, profile, level, worktrees, syntheticEmbeddingConfig));
    }
  }
  return { profile, durationMs: performance.now() - started, overlaps, cumulative };
}

// ---------------------------------------------------------------- M3 / M4

export interface RuntimeRun {
  readonly condition: 'cold' | 'seeded';
  readonly order: number;
  readonly status: 'valid' | 'invalid';
  readonly failures?: readonly string[];
  readonly endpoints?: Readonly<Record<string, number>>;
  readonly submittedInputs?: number;
  readonly providerCalls?: number;
  readonly outcomes?: Readonly<{ l1_hit: number; l2_hit: number; miss: number }>;
  readonly distinctProviderKeys?: number;
  readonly fidelity?: FidelityReport;
  readonly capacity?: CacheCapacity;
  readonly artifactBytes?: Readonly<Record<string, unknown>>;
}

export interface ComparisonReport {
  readonly profile: Profile;
  readonly level: string;
  readonly targetManifestDigest: string;
  readonly source: Readonly<{ status: 'valid' | 'invalid'; failures?: readonly string[]; expectedKeys: number;
    effectiveKeys: number; submittedInputs?: number; runtimeReadyMs?: number; capacity?: CacheCapacity }>;
  readonly targetRequiredKeys: number;
  readonly seededKeys: number;
  readonly expectedUnsharedKeys: number;
  readonly seed?: KeySetSeedResult;
  readonly runs: readonly RuntimeRun[];
}

async function writeTarget(target: CacheSeedTarget, profile: Profile, level: ChangeLevel): Promise<FixtureManifest> {
  if (level.kind === 'increment') {
    const base = await generateFixture(target.projectRoot, profile);
    return (await applyIncrement(target.projectRoot, base)).manifest;
  }
  return generateFixtureVariant(target.projectRoot, profile, variantPlan(profiles[profile].files, level).modified);
}

async function runTarget(condition: 'cold' | 'seeded', order: number, target: CacheSeedTarget, manifest: FixtureManifest,
  seeded: ReadonlySet<string>, expectedUnshared: ReadonlySet<string>, signal: AbortSignal): Promise<RuntimeRun> {
  const collector = new OutcomeCollector(signal);
  const tee = new TeeObserver(collector);
  try {
    const captured = await captureReadiness(createBenchmarkRuntimeFactory(target.projectRoot, tee), collector, manifest,
      systemClock, signal);
    if (captured.status === 'invalid') {
      return { condition, order, status: 'invalid', failures: captured.record.failures.map((failure) => failure.code) };
    }
    try { await captured.assembly.runtime.close(); }
    finally { collector.release(captured.requestId); }
    const accounting = captured.record.cacheAccounting;
    return { condition, order, status: 'valid', endpoints: captured.record.endpoints,
      submittedInputs: accounting.submittedInputs, providerCalls: accounting.providerCalls, outcomes: accounting.outcomes,
      distinctProviderKeys: accounting.distinctProviderKeys,
      fidelity: analyzeFidelity(tee.events, seeded, expectedUnshared),
      capacity: await measureCacheCapacity(target.databasePath),
      artifactBytes: await measureIndexArtifacts(captured.assembly.diagnostics, signal) };
  } finally { collector.releaseAll(); }
}

export async function runChangedTargetComparison(profile: Profile, level: ChangeLevel, coldFirst: boolean,
  signal: AbortSignal): Promise<ComparisonReport> {
  const fixture = await createSiblingGitFixture(profile, signal);
  if (fixture.status === 'skipped') throw new Error('git_unavailable');
  const targets: CacheSeedTarget[] = [];
  let outcome: { report: ComparisonReport } | { error: unknown };
  try { outcome = { report: await compareOnFixture(fixture, targets, profile, level, coldFirst, signal) }; }
  catch (error) { outcome = { error }; }
  const disposals = await Promise.allSettled([...targets.map((target) => target.dispose()), fixture.dispose()]);
  if ('error' in outcome) throw outcome.error;
  if (disposals.some((result) => result.status === 'rejected')) throw new Error('investigation_cleanup_failed');
  return outcome.report;
}

type ReadySiblingFixture = Extract<Awaited<ReturnType<typeof createSiblingGitFixture>>, { status: 'ready' }>;

async function compareOnFixture(fixture: ReadySiblingFixture, targets: CacheSeedTarget[], profile: Profile,
  level: ChangeLevel, coldFirst: boolean, signal: AbortSignal): Promise<ComparisonReport> {
  {
    const sourceRoot = fixture.worktrees[0]?.root;
    if (sourceRoot === undefined) throw new Error('source_worktree_missing');
    const expectedSource = new Set(expectedCacheKeys(fixture.manifest, syntheticEmbeddingConfig));
    // Source A: a real linked worktree indexed cold; its settled cache is the "actual effective cache".
    const sourceCollector = new OutcomeCollector(signal);
    const source = await captureReadiness(createBenchmarkRuntimeFactory(sourceRoot, sourceCollector), sourceCollector,
      fixture.manifest, systemClock, signal);
    if (source.status === 'invalid') {
      sourceCollector.releaseAll();
      return { profile, level: changeLevelId(level), targetManifestDigest: '', targetRequiredKeys: 0, seededKeys: 0,
        expectedUnsharedKeys: 0, runs: [], source: { status: 'invalid', expectedKeys: expectedSource.size, effectiveKeys: 0,
          failures: source.record.failures.map((failure) => failure.code) } };
    }
    const sourceEndpoint: CacheSeedEndpoint = { metadataStore: source.assembly.diagnostics.metadataStore,
      databasePath: source.assembly.diagnostics.metadataDbPath, embeddingConfig: syntheticEmbeddingConfig };
    let cold: CacheSeedTarget; let seededTarget: CacheSeedTarget; let manifest: FixtureManifest; let required: Set<string>;
    let seedResult: KeySetSeedResult; let effective: Set<string>; let seeded: Set<string>;
    // The source runtime is closed whether target preparation, writing or seeding succeeds or throws.
    try {
      cold = await createCacheSeedTarget(); targets.push(cold);
      seededTarget = await createCacheSeedTarget(); targets.push(seededTarget);
      const coldManifest = await writeTarget(cold, profile, level);
      manifest = await writeTarget(seededTarget, profile, level);
      if (coldManifest.digest !== manifest.digest) throw new Error('target_manifest_mismatch');
      required = new Set(expectedCacheKeys(manifest, syntheticEmbeddingConfig));
      effective = effectiveCacheKeys(sourceEndpoint, signal);
      seeded = new Set([...required].filter((key) => effective.has(key)));
      seedResult = await seedKeySet(sourceEndpoint, seededTarget, seeded, signal);
    } finally {
      try { await source.assembly.runtime.close(); }
      finally { sourceCollector.release(source.requestId); sourceCollector.releaseAll(); }
    }
    const sourceCapacity = await measureCacheCapacity(sourceEndpoint.databasePath);
    const expectedUnshared = new Set([...required].filter((key) => !seeded.has(key)));
    await cold.metadataStore.close();
    await seededTarget.metadataStore.close();
    const runs: RuntimeRun[] = [];
    const sequence = coldFirst ? (['cold', 'seeded'] as const) : (['seeded', 'cold'] as const);
    for (const [order, condition] of sequence.entries()) {
      runs.push(condition === 'cold'
        ? await runTarget('cold', order, cold, manifest, new Set(), required, signal)
        : await runTarget('seeded', order, seededTarget, manifest, seeded, expectedUnshared, signal));
    }
    return { profile, level: changeLevelId(level), targetManifestDigest: manifest.digest,
      source: { status: 'valid', expectedKeys: expectedSource.size, effectiveKeys: effective.size,
        submittedInputs: source.record.cacheAccounting.submittedInputs,
        runtimeReadyMs: source.record.endpoints.runtime_ready_ms, capacity: sourceCapacity },
      targetRequiredKeys: required.size, seededKeys: seeded.size, expectedUnsharedKeys: expectedUnshared.size,
      seed: seedResult, runs };
  }
}
