// Nexus #300: integration and fault tests for the opt-in shared embedding cache across Git worktrees.
// Synthetic provider only (no real provider requests). Concurrency assertions follow design §14 F-004.
import { spawn } from 'node:child_process';
import { chmod, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import type { TestContext } from 'vitest';
import { loadConfig } from '../../src/config/index.js';
import type { RuntimeEvent, RuntimeObserver } from '../../src/observability/runtime-observer.js';
import { createRuntimeAssembly } from '../../src/server/runtime-assembly.js';
import type { RuntimeAssembly } from '../../src/server/runtime/assembly-types.js';
import { SharedEmbeddingStore } from '../../src/storage/shared-embedding/store.js';
import { createDisposableWorktreeSet, type DisposableWorktreeSet } from '../benchmarks/performance/git-fixture.js';
import { keyDigest } from '../benchmarks/performance/investigation-300/fidelity.js';
import { createSyntheticProvider, syntheticEmbeddingConfig } from '../benchmarks/performance/synthetic-provider.js';

const FIXTURE_DIR = join(import.meta.dirname, '..', 'fixtures');
const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup().catch(() => undefined); });

async function sandbox(prefix: string): Promise<string> {
  const directory = await realpath(await mkdtemp(join(tmpdir(), prefix)));
  await chmod(directory, 0o700);
  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function openWorktrees(ctx: TestContext): Promise<DisposableWorktreeSet> {
  const set = await createDisposableWorktreeSet('smoke', new AbortController().signal);
  if (set.status === 'skipped') ctx.skip('environment unavailable: git is missing');
  cleanups.push(set.dispose);
  return set;
}

interface Run { readonly assembly: RuntimeAssembly; readonly events: RuntimeEvent[] }

async function openRuntime(projectRoot: string, env: Record<string, string>): Promise<Run> {
  const events: RuntimeEvent[] = [];
  const observer: RuntimeObserver = { onEvent: (event) => { events.push(event); } };
  const config = await loadConfig({ projectRoot, env });
  const assembly = await createRuntimeAssembly({ ...config, embedding: syntheticEmbeddingConfig },
    { createEmbeddingProvider: createSyntheticProvider, observer });
  cleanups.push(async () => { await assembly.runtime.close(); });
  return { assembly, events };
}

async function waitIdle(assembly: RuntimeAssembly): Promise<void> {
  await assembly.options.pipeline.waitForActiveReindex();
  const deadline = Date.now() + 60_000;
  while (assembly.options.pipeline.getProgress().status !== 'idle' && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function indexWith(projectRoot: string, env: Record<string, string>, fullRebuild = true): Promise<Run> {
  const run = await openRuntime(projectRoot, env);
  await run.assembly.runtime.initialize();
  if (fullRebuild) await run.assembly.runtime.reindex(true);
  await waitIdle(run.assembly);
  return run;
}

const sharedEnv = (sharedDir: string, extra: Record<string, string> = {}): Record<string, string> =>
  ({ NEXUS_SHARED_EMBEDDING_CACHE: 'true', NEXUS_SHARED_EMBEDDING_CACHE_DIR: sharedDir, ...extra });
const externalStorageEnv = (storage: string): Record<string, string> => ({
  NEXUS_STORAGE_ROOT_DIR: storage,
  NEXUS_STORAGE_METADATA_DB_PATH: join(storage, 'metadata.db'),
  NEXUS_STORAGE_VECTOR_DB_PATH: join(storage, 'vectors'),
});

const lookupKeys = (events: readonly RuntimeEvent[], outcome?: string): Set<string> => new Set(events.flatMap((event) =>
  event.kind === 'cache_lookup' && (outcome === undefined || event.outcome === outcome) && event.input.keyDigest !== undefined
    ? [event.input.keyDigest] : []));
const providerKeys = (events: readonly RuntimeEvent[]): Set<string> => new Set(events.flatMap((event) =>
  event.kind === 'embedding_batch_submitted' ? event.entries.flatMap((entry) => entry.keyDigest === undefined ? [] : [entry.keyDigest]) : []));
const outcomeCount = (events: readonly RuntimeEvent[], outcome: string): number =>
  events.filter((event) => event.kind === 'cache_lookup' && event.outcome === outcome).length;
const difference = (a: ReadonlySet<string>, b: ReadonlySet<string>): Set<string> => new Set([...a].filter((key) => !b.has(key)));
const sorted = (keys: Iterable<string>): string[] => [...keys].sort();

function localL2Digests(metadataDbPath: string): Set<string> {
  const db = new Database(metadataDbPath, { readonly: true });
  try {
    return new Set((db.prepare('SELECT hash FROM embedding_cache').pluck().all() as string[]).map(keyDigest));
  } finally { db.close(); }
}

async function storeDirectory(sharedDir: string): Promise<string> {
  const entries = await readdir(sharedDir);
  expect(entries).toHaveLength(1);
  return join(sharedDir, entries[0] ?? '');
}

/** Appends a unique exported declaration to every 10th TypeScript file (≈10% change). */
async function changeTenPercent(root: string): Promise<number> {
  const files = (await readdir(root, { recursive: true }))
    .filter((file) => file.endsWith('.ts') && !file.includes('.nexus') && !file.includes('.git')).sort();
  const chosen = files.filter((_, index) => index % 10 === 0);
  for (const [index, file] of chosen.entries()) {
    const path = join(root, file);
    await writeFile(path, `${await readFile(path, 'utf8')}\nexport function changedSibling${index}(): string {\n  return 'changed-${index}';\n}\n`);
  }
  return chosen.length;
}

describe('shared embedding cache across worktrees (#300)', () => {
  it('sibling worktree reuses vectors, writes them through to local L2 and changed sibling embeds only unshared content',
    { timeout: 240_000 }, async (ctx) => {
      const set = await openWorktrees(ctx);
      const sharedDir = join(await sandbox('nexus-shared-int-'), 'cache');

      const first = await indexWith(set.primary, sharedEnv(sharedDir));
      const firstKeys = lookupKeys(first.events);
      expect(firstKeys.size).toBeGreaterThan(0);
      expect(sorted(providerKeys(first.events))).toEqual(sorted(firstKeys));
      expect(first.assembly.options.sharedEmbeddingStatus?.()).toEqual({ state: 'active' });
      await first.assembly.runtime.close();

      const same = await indexWith(set.linkedA, sharedEnv(sharedDir));
      const sameKeys = lookupKeys(same.events);
      expect(sorted(providerKeys(same.events))).toEqual(sorted(difference(sameKeys, firstKeys)));
      expect(providerKeys(same.events).size).toBe(0);
      expect(sorted(lookupKeys(same.events, 'shared_hit'))).toEqual(sorted(sameKeys));
      expect(outcomeCount(same.events, 'miss')).toBe(0);
      const sameDb = same.assembly.diagnostics.metadataDbPath;
      await same.assembly.runtime.close();
      const l2 = localL2Digests(sameDb);
      for (const key of sameKeys) expect(l2.has(key)).toBe(true);

      const changedFiles = await changeTenPercent(set.linkedB);
      expect(changedFiles).toBeGreaterThan(0);
      const changed = await indexWith(set.linkedB, sharedEnv(sharedDir));
      const changedKeys = lookupKeys(changed.events);
      const expectedUnshared = difference(changedKeys, firstKeys);
      expect(expectedUnshared.size).toBeGreaterThan(0);
      // Fidelity: the provider sees exactly the keys no earlier worktree embedded — no more, no fewer.
      expect(sorted(providerKeys(changed.events))).toEqual(sorted(expectedUnshared));
      expect(lookupKeys(changed.events, 'shared_hit').size).toBe(changedKeys.size - expectedUnshared.size);
    });

  it('warm restart passes integrity preflight after the shared cache directory is deleted', { timeout: 180_000 }, async (ctx) => {
    const set = await openWorktrees(ctx);
    const sharedDir = join(await sandbox('nexus-shared-int-'), 'cache');
    await (await indexWith(set.primary, sharedEnv(sharedDir))).assembly.runtime.close();
    const seeded = await indexWith(set.linkedA, sharedEnv(sharedDir));
    expect(outcomeCount(seeded.events, 'shared_hit')).toBeGreaterThan(0);
    await seeded.assembly.runtime.close();
    await rm(sharedDir, { recursive: true, force: true });

    const restarted = await indexWith(set.linkedA, sharedEnv(sharedDir), false);
    expect(restarted.assembly.options.pipeline.getProgress().lastError).toBeUndefined();
    expect(providerKeys(restarted.events).size).toBe(0);
    await restarted.assembly.runtime.reindex(true);
    await waitIdle(restarted.assembly);
    expect(providerKeys(restarted.events).size).toBe(0);
    expect(restarted.assembly.options.pipeline.getProgress().lastError).toBeUndefined();
  });

  it('worktree state stays isolated while vectors are shared', { timeout: 180_000 }, async (ctx) => {
    const set = await openWorktrees(ctx);
    const sharedDir = join(await sandbox('nexus-shared-int-'), 'cache');
    await writeFile(join(set.primary, 'sentinel-primary.ts'), "export const uniqueSentinelPrimaryMarker = 'primary';\n");
    const primary = await indexWith(set.primary, sharedEnv(sharedDir));
    const linked = await indexWith(set.linkedA, sharedEnv(sharedDir));
    expect(outcomeCount(linked.events, 'shared_hit')).toBeGreaterThan(0);
    expect(linked.assembly.diagnostics.metadataDbPath).not.toBe(primary.assembly.diagnostics.metadataDbPath);
    expect(linked.assembly.diagnostics.vectorDbPath).not.toBe(primary.assembly.diagnostics.vectorDbPath);
    expect(await primary.assembly.diagnostics.metadataStore.getAllPaths()).toContain('sentinel-primary.ts');
    expect(await linked.assembly.diagnostics.metadataStore.getAllPaths()).not.toContain('sentinel-primary.ts');
    const grep = await linked.assembly.options.orchestrator.search({ query: 'uniqueSentinelPrimaryMarker', topK: 20 });
    expect(grep.results.some((result) => result.chunk.filePath.endsWith('sentinel-primary.ts'))).toBe(false);
    expect(await linked.assembly.diagnostics.metadataStore.getDeadLetterEntries()).toEqual([]);
  });

  it('corrupt cache.db degrades without changing results', { timeout: 180_000 }, async (ctx) => {
    const set = await openWorktrees(ctx);
    const base = await sandbox('nexus-shared-int-');
    const sharedDir = join(base, 'cache');
    await (await indexWith(set.primary, sharedEnv(sharedDir))).assembly.runtime.close();
    const directory = await storeDirectory(sharedDir);
    for (const suffix of ['-wal', '-shm']) await rm(join(directory, `cache.db${suffix}`), { force: true });
    await writeFile(join(directory, 'cache.db'), 'not a sqlite database '.repeat(512), { mode: 0o600 });

    const degraded = await indexWith(set.linkedA, { ...sharedEnv(sharedDir), ...externalStorageEnv(join(base, 'storage-degraded')) });
    expect(degraded.assembly.options.sharedEmbeddingStatus?.()).toEqual({ state: 'degraded', reason: 'corrupt' });
    const disabled = await indexWith(set.linkedA, externalStorageEnv(join(base, 'storage-disabled')));
    expect(disabled.assembly.options.sharedEmbeddingStatus?.()).toEqual({ state: 'disabled' });
    expect(sorted(providerKeys(degraded.events))).toEqual(sorted(providerKeys(disabled.events)));
    expect(outcomeCount(degraded.events, 'shared_hit')).toBe(0);
    const stats = async (run: Run) => (await run.assembly.diagnostics.metadataStore.getIndexStats())?.totalChunks;
    expect(await stats(degraded)).toBe(await stats(disabled));
    expect(degraded.assembly.options.pipeline.getProgress().lastError).toBeUndefined();
  });
});

interface ChildDone { readonly inserted: number; readonly conflicts: number; readonly skippedBusy: number; readonly invalid: number; readonly attempted: number }

function spawnPublisher(spec: Record<string, unknown>) {
  const proc = spawn(process.execPath, ['--no-warnings', '--import', join(FIXTURE_DIR, 'storage-ownership', 'ts-resolve-hooks.mjs'),
    join(FIXTURE_DIR, 'shared-embedding', 'publisher-child.mjs'), JSON.stringify(spec)], { stdio: ['ignore', 'pipe', 'inherit'] });
  const lines: Array<Record<string, unknown>> = [];
  const waiters: Array<() => void> = [];
  createInterface({ input: proc.stdout }).on('line', (line) => {
    lines.push(JSON.parse(line) as Record<string, unknown>);
    for (const wake of waiters.splice(0)) wake();
  });
  const exited = new Promise<number | null>((resolve) => { proc.on('exit', (code) => { resolve(code); }); });
  cleanups.push(async () => { if (proc.exitCode === null && proc.signalCode === null) { proc.kill('SIGKILL'); await exited; } });
  const waitFor = async (event: string): Promise<Record<string, unknown>> => {
    for (;;) {
      const found = lines.find((line) => line.event === event);
      if (found !== undefined) return found;
      if (proc.exitCode !== null || proc.signalCode !== null) throw new Error(`child exited before ${event}`);
      await new Promise<void>((resolve) => { waiters.push(resolve); setTimeout(resolve, 100); });
    }
  };
  return { proc, exited, waitFor };
}

const DIMS = 8;
const childKey = (index: number) => `embedding:v1:fp:${String(index).padStart(7, '0')}`;
const childVector = (publisher: 'A' | 'B', index: number) =>
  Array.from({ length: DIMS }, (_, d) => Math.fround(((index + 1) * (d + 1)) / (publisher === 'A' ? 7 : 11)));

describe('shared embedding store across processes (#300, F-004)', () => {
  it('concurrent publishers never corrupt, duplicate or overwrite stored vectors', { timeout: 120_000 }, async () => {
    const directory = await sandbox('nexus-shared-proc-');
    const databasePath = join(directory, 'cache.db');
    const a = spawnPublisher({ databasePath, publisher: 'A', start: 0, count: 2_000, dims: DIMS, batch: 64 });
    const b = spawnPublisher({ databasePath, publisher: 'B', start: 1_000, count: 2_000, dims: DIMS, batch: 64 });
    const [doneA, doneB] = await Promise.all([a.waitFor('done'), b.waitFor('done')]) as unknown as [ChildDone, ChildDone];
    expect(await a.exited).toBe(0);
    expect(await b.exited).toBe(0);
    for (const done of [doneA, doneB]) {
      expect(done.invalid).toBe(0);
      expect(done.inserted + done.conflicts + done.skippedBusy).toBe(done.attempted);
    }
    const db = new Database(databasePath, { readonly: true });
    const stored = db.prepare('SELECT COUNT(*) FROM vectors').pluck().get() as number;
    const distinct = db.prepare('SELECT COUNT(DISTINCT cache_key) FROM vectors').pluck().get() as number;
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
    db.close();
    expect(distinct).toBe(stored);
    expect(stored).toBe(doneA.inserted + doneB.inserted);
    expect(stored).toBeLessThanOrEqual(3_000);
    const store = SharedEmbeddingStore.open(databasePath);
    try {
      const keys = Array.from({ length: 3_000 }, (_, index) => childKey(index));
      const result = store.lookup(keys, DIMS);
      expect(result.rejected).toBe(0);
      expect(result.vectors.size).toBe(stored);
      for (const [index, key] of keys.entries()) {
        const vector = result.vectors.get(key);
        if (vector === undefined) continue;
        const candidates = index < 1_000 ? [childVector('A', index)] : index >= 2_000 ? [childVector('B', index)]
          : [childVector('A', index), childVector('B', index)];
        expect(candidates).toContainEqual(vector);
      }
    } finally { store.close(); }
  });

  it('SIGKILL during publish leaves a usable store with no invalid rows', { timeout: 60_000 }, async () => {
    const directory = await sandbox('nexus-shared-proc-');
    const databasePath = join(directory, 'cache.db');
    const child = spawnPublisher({ databasePath, publisher: 'A', start: 0, count: 0, dims: DIMS, batch: 256, loop: true });
    await child.waitFor('progress');
    await new Promise((resolve) => setTimeout(resolve, 50));
    child.proc.kill('SIGKILL');
    await child.exited;
    const store = SharedEmbeddingStore.open(databasePath);
    try {
      const db = new Database(databasePath, { readonly: true });
      const stored = db.prepare('SELECT COUNT(*) FROM vectors').pluck().get() as number;
      const maxKey = db.prepare('SELECT MAX(cache_key) FROM vectors').pluck().get() as string;
      expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
      db.close();
      expect(stored).toBeGreaterThanOrEqual(256);
      const upper = Number(maxKey.slice('embedding:v1:fp:'.length)) + 1;
      const result = store.lookup(Array.from({ length: upper }, (_, index) => childKey(index)), DIMS);
      expect(result.rejected).toBe(0);
      expect(result.vectors.size).toBe(stored);
      expect(store.publish([{ hash: childKey(upper), vector: childVector('A', upper) }]).inserted).toBe(1);
    } finally { store.close(); }
  });
});

