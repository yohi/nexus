import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_BATCH_SIZE } from '../../src/config/index.js';
import { acquireProcessLock, LOCK_FILENAME } from '../../src/server/process-lock.js';
import { PROJECT_ENDPOINT_FILENAME } from '../../src/server/project-endpoint.js';
import { ensureProjectEndpoint } from '../../src/server/project-connector.js';
import type { SpawnFn } from '../../src/server/project-connector.js';
import { createRuntimeAssembly } from '../../src/server/runtime-assembly.js';
import type { RuntimeAssembly } from '../../src/server/runtime/assembly-types.js';
import {
  claimPathFor, DIRECTORY_CLAIM_FILENAME, readOwnerClaim, resolveStorageOwnershipTargets, type WriterAdmission,
} from '../../src/server/storage-ownership/index.js';
import { sqliteFcntlLockBackend } from '../../src/server/storage-ownership/claims.js';
import type { Config } from '../../src/types/index.js';
import { createSyntheticProvider, syntheticEmbeddingConfig } from '../benchmarks/performance/synthetic-provider.js';

// Red collision evidence for Nexus #297. Everything lives in disposable temp directories. Each test asserts that a
// foreign owner's bytes survive a colliding startup attempt, and that the colliding attempt is refused. A failure
// here is an OBSERVED safety gap in the unchanged implementation, not a flaky test.

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup().catch(() => undefined); });

interface Targets { readonly root: string; readonly metadataDbPath: string; readonly vectorDbPath: string }

async function sandbox(): Promise<string> {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'nexus-ownership-')));
  cleanups.push(() => rm(base, { recursive: true, force: true }));
  return base;
}

async function project(base: string, name: string): Promise<string> {
  const root = join(base, name);
  await mkdir(root, { recursive: true });
  await writeFile(join(root, 'owner.ts'), `export const owner = '${name}';\n`);
  return root;
}

const targetsFor = (storage: string): Targets =>
  ({ root: storage, metadataDbPath: join(storage, 'metadata.db'), vectorDbPath: join(storage, 'vectors') });

function configFor(projectRoot: string, targets: Targets): Config {
  return {
    projectRoot, projectName: 'ownership-fixture', packageMode: false,
    storage: { rootDir: targets.root, metadataDbPath: targets.metadataDbPath, vectorDbPath: targets.vectorDbPath,
      batchSize: DEFAULT_BATCH_SIZE },
    embedding: syntheticEmbeddingConfig,
    indexing: { maxFileBytes: 1_048_576, maxChunkChars: 4096, chunkConcurrency: 1, embedBatchWindowSize: 16 },
    watcher: { debounceMs: 100, maxQueueSize: 10_000, fullScanThreshold: 5_000, ignorePaths: ['.git', '.nexus', 'node_modules'] },
    lsp: { enabled: false, typescript: { executable: null, args: ['--stdio'] },
      startupTimeoutMs: 10_000, requestTimeoutMs: 10_000, idleTimeoutMs: 60_000 },
  };
}

async function open(config: Config): Promise<RuntimeAssembly> {
  const assembly = await createRuntimeAssembly(config, { createEmbeddingProvider: createSyntheticProvider });
  cleanups.push(async () => { await assembly.runtime.close(); });
  return assembly;
}

/** Starts the runtime and drives a real full index so that stores are genuinely written (or refused). */
async function startAndIndex(assembly: RuntimeAssembly): Promise<void> {
  await assembly.runtime.initialize();
  await assembly.runtime.reindex(true);
  await assembly.options.pipeline.waitForActiveReindex();
  const deadline = Date.now() + 30_000;
  while (assembly.options.pipeline.getProgress().status !== 'idle') {
    if (Date.now() >= deadline) throw new Error('index_did_not_reach_idle');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/**
 * Admission (open) is the only thing that may yield admitted:false. Indexing runs after admission and its outcome is
 * reported separately, so an indexing failure can never be mistaken for a refused admission.
 */
async function attempt(config: Config, index = false):
  Promise<{ admitted: boolean; indexed: boolean; error?: unknown; indexError?: unknown }> {
  let assembly: RuntimeAssembly;
  try { assembly = await open(config); }
  catch (error) { return { admitted: false, indexed: false, error }; }
  if (!index) return { admitted: true, indexed: false };
  try { await startAndIndex(assembly); return { admitted: true, indexed: true }; }
  catch (indexError) { return { admitted: true, indexed: false, indexError }; }
}

/** Opens owner A and drives a real index so its stores hold data; A stays live (holding its locks). */
async function liveOwner(config: Config): Promise<void> {
  const assembly = await open(config);
  await startAndIndex(assembly);
}

/** Byte-level digest of every file below each path (SQLite sidecars and Lance tables included). */
async function digest(...paths: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (path: string): Promise<void> => {
    let info;
    try { info = await lstat(path); } catch { out[path] = 'absent'; return; }
    if (info.isDirectory()) {
      out[`${path}/`] = 'dir';
      for (const entry of (await readdir(path)).sort()) {
        if (entry === '.nexus-lock') continue; // lock directory carries mtime updates by design
        await walk(join(path, entry));
      }
    } else if (info.isSymbolicLink()) out[path] = 'symlink';
    else out[path] = createHash('sha256').update(await readFile(path)).digest('hex');
  };
  for (const path of paths) await walk(path);
  return out;
}

const foreignEndpoint = (projectRoot: string, pid: number) =>
  `${JSON.stringify({ instanceId: 'foreign-instance', pid, projectRoot, url: 'http://127.0.0.1:9/' })}\n`;
const DEAD_PID = 2_147_483_000;

describe('storage ownership collisions (red evidence against unchanged implementation)', () => {
  // CONTROL, not a red gap: originally the pre-existing proper-lockfile project lock on rootDir refused a second owner
  // of the same root. Since Task 4, writer admission runs first and refuses with owner_conflict before the lock. The
  // foreign endpoint.json/nexus.pid below are test-seeded bytes (assembly itself never writes them). The red S01 cases
  // are the two stale-foreign descriptor/PID tests that follow.
  it('S01_red_shared_root', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const [rootA, rootB] = [await project(base, 'ownerA'), await project(base, 'ownerB')];
    const shared = targetsFor(join(base, 'shared-storage'));
    const a = await attempt(configFor(rootA, shared));
    expect(a.admitted).toBe(true);
    await writeFile(join(shared.root, PROJECT_ENDPOINT_FILENAME), foreignEndpoint(rootA, process.pid));
    await writeFile(join(shared.root, LOCK_FILENAME), `${process.pid}\n`);
    const before = await digest(join(shared.root, PROJECT_ENDPOINT_FILENAME), join(shared.root, LOCK_FILENAME),
      shared.metadataDbPath, `${shared.metadataDbPath}-wal`, `${shared.metadataDbPath}-shm`, shared.vectorDbPath);
    const b = await attempt(configFor(rootB, shared));
    const after = await digest(join(shared.root, PROJECT_ENDPOINT_FILENAME), join(shared.root, LOCK_FILENAME),
      shared.metadataDbPath, `${shared.metadataDbPath}-wal`, `${shared.metadataDbPath}-shm`, shared.vectorDbPath);
    expect(after).toEqual(before);
    expect(b.admitted).toBe(false);
    // Task 4: writer admission now precedes the project lock, so the refusal is the ownership conflict itself.
    expect(b.error).toMatchObject({ code: 'owner_conflict' });
  });

  it('S01_red_shared_root_stale_foreign_descriptor_via_bridge', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const [rootA, rootB] = [await project(base, 'ownerA'), await project(base, 'ownerB')];
    const storageDir = join(base, 'shared-storage');
    await mkdir(storageDir, { recursive: true });
    const endpointPath = join(storageDir, PROJECT_ENDPOINT_FILENAME);
    await writeFile(endpointPath, foreignEndpoint(rootA, DEAD_PID));
    const before = await digest(endpointPath);
    const spawnCalls: string[][] = [];
    const spawn: SpawnFn = (command, args) => {
      spawnCalls.push([command, ...args]);
      throw new Error('spawn must not occur after ownership refusal');
    };
    // Task 5: the Bridge passes the full effective target set and runs a read-only preflight first.
    const storageOwnershipTargets = await resolveStorageOwnershipTargets(configFor(rootB, targetsFor(storageDir)));
    const outcome = await ensureProjectEndpoint({ projectRoot: rootB, storageDir, storageOwnershipTargets, childExecutable: 'unused', env: {},
      spawn, fetch: () => Promise.reject(new Error('fixture_no_network')), startupTimeoutMs: 1_000, pollIntervalMs: 20 })
      .then(() => undefined, (error: unknown) => error);
    expect(outcome).toMatchObject({ name: 'StorageOwnershipRefusedError' });
    expect(String(outcome)).toContain('Storage ownership preflight refused');
    expect(spawnCalls).toEqual([]);
    expect(await digest(endpointPath)).toEqual(before); // foreign descriptor bytes must survive
  });

  it('refuses a target that collides with a live metadata sidecar reservation', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const rootA = await project(base, 'ownerA');
    const rootB = await project(base, 'ownerB');
    const ownerTargets = { ...targetsFor(join(base, 'owner-storage')),
      metadataDbPath: join(base, 'shared-metadata', 'metadata.db') };
    await liveOwner(configFor(rootA, ownerTargets));

    const sidecarTarget = `${ownerTargets.metadataDbPath}-journal`;
    const challenger = await attempt(configFor(rootB, {
      ...targetsFor(join(base, 'challenger-storage')),
      metadataDbPath: sidecarTarget,
    }));

    expect(challenger.admitted).toBe(false);
    expect(challenger.error).toMatchObject({ code: 'writer_busy' });
  });

  it('S01_red_shared_root_stale_foreign_pid_file', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const storageDir = join(base, 'shared-storage');
    await mkdir(storageDir, { recursive: true });
    const pidPath = join(storageDir, LOCK_FILENAME);
    await writeFile(pidPath, `${DEAD_PID}\n`);
    const before = await digest(pidPath);
    // Second owner holds no writer admission for this root (Task 4 made the admission parameter mandatory).
    const unadmitted = { handle: {} as WriterAdmission, config: { storage: { rootDir: join(base, 'elsewhere') } } as Config };
    await expect(acquireProcessLock(storageDir, unadmitted))
      .rejects.toMatchObject({ code: 'invalid_writer_admission' });
    expect(await digest(pidPath)).toEqual(before); // foreign PID bytes must survive a refused startup
  });

  it('S02_red_shared_metadata', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const [rootA, rootB] = [await project(base, 'ownerA'), await project(base, 'ownerB')];
    const sharedMetadata = join(base, 'shared-meta', 'metadata.db');
    const a = targetsFor(join(base, 'storage-a'));
    const b = targetsFor(join(base, 'storage-b'));
    await liveOwner(configFor(rootA, { ...a, metadataDbPath: sharedMetadata }));
    const files = [sharedMetadata, `${sharedMetadata}-wal`, `${sharedMetadata}-shm`, a.vectorDbPath];
    const before = await digest(...files);
    const second = await attempt(configFor(rootB, { ...b, metadataDbPath: sharedMetadata }), true);
    expect(await digest(...files)).toEqual(before);
    expect(second.admitted).toBe(false); // refusal at admission, never an indexing failure
  });

  it('S03_red_shared_vector', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const [rootA, rootB] = [await project(base, 'ownerA'), await project(base, 'ownerB')];
    const sharedVectors = join(base, 'shared-vectors');
    const a = targetsFor(join(base, 'storage-a'));
    const b = targetsFor(join(base, 'storage-b'));
    await liveOwner(configFor(rootA, { ...a, vectorDbPath: sharedVectors }));
    const before = await digest(sharedVectors, a.metadataDbPath, b.metadataDbPath);
    const second = await attempt(configFor(rootB, { ...b, vectorDbPath: sharedVectors }), true);
    expect(await digest(sharedVectors, a.metadataDbPath)).toEqual(
      Object.fromEntries(Object.entries(before).filter(([key]) => !key.startsWith(b.metadataDbPath))));
    expect(second.admitted).toBe(false); // refusal at admission, never an indexing failure
  });

  describe('S04_red_symlink_alias', () => {
    // NOTE: the 'root' case is a control that passes through the pre-existing realpath-based project lock; metadata and
    // vector are the red cases.
    it.each(['root', 'metadata', 'vector'] as const)('S04_red_symlink_alias_%s', { timeout: 60_000 }, async (target) => {
      const base = await sandbox();
      const [rootA, rootB] = [await project(base, 'ownerA'), await project(base, 'ownerB')];
      const a = targetsFor(join(base, 'storage-a'));
      const b = targetsFor(join(base, 'storage-b'));
      await liveOwner(configFor(rootA, a));
      const alias = join(base, `alias-${target}`);
      let colliding: Targets;
      if (target === 'root') { await symlink(a.root, alias, 'dir'); colliding = { ...b, root: alias }; }
      else if (target === 'metadata') { await symlink(a.root, alias, 'dir'); colliding = { ...b, metadataDbPath: join(alias, 'metadata.db') }; }
      else { await symlink(a.vectorDbPath, alias, 'dir'); colliding = { ...b, vectorDbPath: alias }; }
      const before = await digest(a.root);
      const second = await attempt(configFor(rootB, colliding), true);
      const after = await digest(a.root);
      expect(after).toEqual(before);
      expect(second.admitted).toBe(false); // refusal at admission, never an indexing failure // collision must follow real paths, not lexical spelling
    });
  });

  it('S12_red_memory_vector_shared_metadata', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const [rootA, rootB] = [await project(base, 'ownerA'), await project(base, 'ownerB')];
    const sharedMetadata = join(base, 'shared-meta', 'metadata.db');
    const a = { ...targetsFor(join(base, 'storage-a')), metadataDbPath: sharedMetadata, vectorDbPath: 'memory://' };
    const b = { ...targetsFor(join(base, 'storage-b')), metadataDbPath: sharedMetadata, vectorDbPath: 'memory://' };
    await liveOwner(configFor(rootA, a));
    const files = [sharedMetadata, `${sharedMetadata}-wal`, `${sharedMetadata}-shm`];
    const before = await digest(...files);
    const second = await attempt(configFor(rootB, b), true);
    expect(await digest(...files)).toEqual(before);
    expect(second.admitted).toBe(false); // refusal at admission, never an indexing failure // ephemeral vectors must not mask a shared persistent metadata store
  });

  it('S12_control_memory_vector_shared_root', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const [rootA, rootB] = [await project(base, 'ownerA'), await project(base, 'ownerB')];
    const shared = { ...targetsFor(join(base, 'shared-storage')), vectorDbPath: 'memory://' };
    expect((await attempt(configFor(rootA, shared))).admitted).toBe(true);
    expect((await attempt(configFor(rootB, shared))).admitted).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Task 6: positive acceptance (S05, S06, S11) with real runtime assemblies writing real stores.
// ---------------------------------------------------------------------------------------------------------------

async function onlyFile(root: string, name: string): Promise<string> {
  const file = `only-${name}.ts`;
  await writeFile(join(root, file), `export const onlyMarker${name} = '${name}';\n`);
  return file;
}

async function expectClaimOwner(resource: string, kind: 'file' | 'directory', owner: string): Promise<void> {
  const claim = await readOwnerClaim(claimPathFor(resource, kind));
  expect(claim.state === 'present' && claim.claim.ownerProjectRoot).toBe(owner);
}

describe('positive storage ownership acceptance (Task 6)', () => {
  it('S05_disjoint_custom_targets_run_concurrently', { timeout: 120_000 }, async () => {
    const base = await sandbox();
    const [rootA, rootB] = [await project(base, 'ownerA'), await project(base, 'ownerB')];
    const [fileA, fileB] = [await onlyFile(rootA, 'ownerA'), await onlyFile(rootB, 'ownerB')];
    // Fully custom, disjoint targets outside both projects; the three targets do not even share a parent.
    const custom = (name: string): Targets => ({ root: join(base, `root-${name}`),
      metadataDbPath: join(base, `meta-${name}`, 'metadata.db'), vectorDbPath: join(base, `vec-${name}`) });
    const [a, b] = [custom('a'), custom('b')];
    const [assemblyA, assemblyB] = [await open(configFor(rootA, a)), await open(configFor(rootB, b))];
    await Promise.all([startAndIndex(assemblyA), startAndIndex(assemblyB)]); // both live writers at the same time
    const [pathsA, pathsB] = [await assemblyA.diagnostics.metadataStore.getAllPaths(), await assemblyB.diagnostics.metadataStore.getAllPaths()];
    expect(pathsA).toContain(fileA);
    expect(pathsA).not.toContain(fileB);
    expect(pathsB).toContain(fileB);
    expect(pathsB).not.toContain(fileA);
    for (const [owner, t] of [[rootA, a], [rootB, b]] as const) {
      await expectClaimOwner(t.root, 'directory', owner);
      await expectClaimOwner(t.metadataDbPath, 'file', owner);
      await expectClaimOwner(t.vectorDbPath, 'directory', owner);
    }
  });

  it('S06_same_owner_sequential_restart_preserves_data', { timeout: 120_000 }, async () => {
    const base = await sandbox();
    const owner = await project(base, 'owner');
    const file = await onlyFile(owner, 'owner');
    const t = targetsFor(join(base, 'storage'));
    const first = await open(configFor(owner, t));
    await startAndIndex(first);
    const paths = await first.diagnostics.metadataStore.getAllPaths();
    expect(paths).toContain(file);
    await first.runtime.close();
    const claims = claimFiles(t.root);
    const claimsBefore = await digest(...claims);
    const metadataInode = (await lstat(t.metadataDbPath)).ino;
    const restarted = await attempt(configFor(owner, t));
    expect(restarted.admitted).toBe(true);
    expect(await digest(...claims)).toEqual(claimsBefore); // claims neither rewritten nor re-published
    expect((await lstat(t.metadataDbPath)).ino).toBe(metadataInode);
    const second = await open(configFor(owner, t)).then(() => 'admitted', (error: unknown) => error);
    expect(second).toMatchObject({ code: 'writer_busy' }); // still one writer while the restarted runtime is live
  });

  it('S11_memory_vectors_are_runtime_private_without_persistent_claims', { timeout: 120_000 }, async () => {
    const base = await sandbox();
    const [rootA, rootB] = [await project(base, 'ownerA'), await project(base, 'ownerB')];
    const [fileA, fileB] = [await onlyFile(rootA, 'ownerA'), await onlyFile(rootB, 'ownerB')];
    const a = { ...targetsFor(join(base, 'storage-a')), vectorDbPath: 'memory://' };
    const b = { ...targetsFor(join(base, 'storage-b')), vectorDbPath: 'memory://' };
    const [assemblyA, assemblyB] = [await open(configFor(rootA, a)), await open(configFor(rootB, b))];
    await Promise.all([startAndIndex(assemblyA), startAndIndex(assemblyB)]);
    const [pathsA, pathsB] = [await assemblyA.diagnostics.metadataStore.getAllPaths(), await assemblyB.diagnostics.metadataStore.getAllPaths()];
    expect(pathsA).toContain(fileA);
    expect(pathsA).not.toContain(fileB);
    expect(pathsB).toContain(fileB);
    expect(pathsB).not.toContain(fileA);
    for (const [owner, t] of [[rootA, a], [rootB, b]] as const) {
      await expectClaimOwner(t.root, 'directory', owner);
      await expectClaimOwner(t.metadataDbPath, 'file', owner);
      // No persistent vector directory, no vector claim and no forced canonicalization of the sentinel.
      expect((await readdir(t.root)).filter((entry) => entry === 'vectors')).toEqual([]);
      const resolved = await resolveStorageOwnershipTargets(configFor(owner, t));
      expect(resolved.vectorDbPath).toEqual({ kind: 'ephemeral', source: 'memory://' });
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Task 3: writer admission across REAL separate processes (kernel-backed leases, crash release, pause, ordering).
// ---------------------------------------------------------------------------------------------------------------

const FIXTURE_DIR = join(import.meta.dirname, '..', 'fixtures', 'storage-ownership');

interface ChildSpec {
  readonly projectRoot: string; readonly rootDir: string; readonly metadataDbPath: string; readonly vectorDbPath: string;
  readonly coordinationRoot: string; readonly hold?: boolean;
}
interface ChildEvent { readonly pid: number; readonly event: 'admitted' | 'refused' | 'released'; readonly code?: string }

class AdmissionChild {
  readonly events: ChildEvent[] = [];
  private readonly waiters: Array<() => void> = [];
  readonly exited: Promise<number | null>;
  constructor(readonly proc: ChildProcess) {
    let buffer = '';
    proc.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      buffer += chunk;
      for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
        const line = buffer.slice(0, i); buffer = buffer.slice(i + 1);
        if (line.trim()) this.events.push(JSON.parse(line) as ChildEvent);
        for (const w of this.waiters.splice(0)) w();
      }
    });
    this.exited = new Promise((resolve) => proc.on('exit', (code) => { resolve(code); for (const w of this.waiters.splice(0)) w(); }));
  }
  async outcome(timeoutMs = 20_000): Promise<ChildEvent> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = this.events.find((e) => e.event === 'admitted' || e.event === 'refused');
      if (found) return found;
      if (this.proc.exitCode !== null || Date.now() > deadline) throw new Error(`child_no_outcome (exit ${this.proc.exitCode})`);
      await new Promise<void>((resolve) => { this.waiters.push(resolve); setTimeout(resolve, 100); });
    }
  }
  async release(): Promise<void> {
    if (this.events.some((event) => event.event === 'refused')) {
      await this.exited;
      return;
    }
    this.proc.stdin?.write('release\n');
    await this.exited;
  }
}

function spawnAdmission(spec: ChildSpec, env: NodeJS.ProcessEnv = process.env): AdmissionChild {
  const proc = spawn(process.execPath, ['--no-warnings', '--import', join(FIXTURE_DIR, 'ts-resolve-hooks.mjs'),
    join(FIXTURE_DIR, 'admission-child.mjs'), JSON.stringify(spec)], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  const child = new AdmissionChild(proc);
  cleanups.push(async () => { if (proc.exitCode === null && proc.signalCode === null) { proc.kill('SIGCONT'); proc.kill('SIGKILL'); await child.exited; } });
  return child;
}

const specFor = (projectRoot: string, storage: string, coordinationRoot: string, extra: Partial<ChildSpec> = {}): ChildSpec => ({
  projectRoot, rootDir: storage, metadataDbPath: join(storage, 'metadata.db'), vectorDbPath: join(storage, 'vectors'),
  coordinationRoot, ...extra,
});
const claimFiles = (storage: string): string[] =>
  [join(storage, DIRECTORY_CLAIM_FILENAME), claimPathFor(join(storage, 'metadata.db'), 'file'), join(storage, 'vectors', DIRECTORY_CLAIM_FILENAME)];

describe('storage writer admission across processes (Task 3)', () => {
  it('keeps a fixture lease provable during fixture lock churn', { timeout: 120_000 }, async () => {
    const base = await sandbox();
    const owner = await project(base, 'owner');
    const coord = join(base, 'coord');
    const heldPath = join(base, 'held-lock');
    const heldLease = sqliteFcntlLockBackend.tryAcquire(heldPath);
    if (!heldLease) throw new Error('fixture_lease_not_acquired');
    expect(heldLease).not.toBeNull();

    let successfulProofs = 0;
    let falseNegatives = 0;
    const churnProcesses = 30;
    const proofsPerProcess = 10;

    try {
      for (let round = 0; round < churnProcesses; round += 1) {
        const churn = spawnAdmission(specFor(owner, join(base, `churn-${round}`), coord));
        expect((await churn.outcome()).event).toBe('admitted');
        for (let proof = 0; proof < proofsPerProcess; proof += 1) {
          if (heldLease.isHeld()) successfulProofs += 1;
          else falseNegatives += 1;
        }
        await churn.exited;
      }
    } finally {
      heldLease.release();
    }

    const counts = `successful proofs=${successfulProofs}, false negatives=${falseNegatives}`;
    console.log(`fixture lease churn: ${counts}`);
    expect(successfulProofs, counts).toBe(churnProcesses * proofsPerProcess);
    expect(falseNegatives, counts).toBe(0);
  });

  it('refuses admission in another process after the coordination parent is replaced', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const owner = await project(base, 'owner');
    const parent = join(base, 'coord-parent');
    const coordinationRoot = join(parent, 'coord');
    const movedParent = join(base, 'coord-parent-original');
    const spec = specFor(owner, join(base, 'storage'), coordinationRoot, { hold: true });
    const first = spawnAdmission(spec);
    expect((await first.outcome()).event).toBe('admitted');

    await rename(parent, movedParent);
    await mkdir(parent, { mode: 0o700 });

    const second = spawnAdmission(spec);
    expect(await second.outcome()).toMatchObject({ event: 'refused' });
    await second.release();
    await first.release();
  });

  it('refuses admission in another process after the coordination root is replaced', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const owner = await project(base, 'owner');
    const parent = join(base, 'coord-parent');
    const coordinationRoot = join(parent, 'coord');
    const movedRoot = join(parent, 'coord-original');
    const spec = specFor(owner, join(base, 'storage'), coordinationRoot, { hold: true });
    const first = spawnAdmission(spec);
    expect((await first.outcome()).event).toBe('admitted');

    await rename(coordinationRoot, movedRoot);
    await mkdir(coordinationRoot, { mode: 0o700 });

    const second = spawnAdmission(spec);
    expect(await second.outcome()).toMatchObject({ event: 'refused' });
    await second.release();
    await first.release();
  });

  it('S09_same_owner_second_independent_writer_is_rejected', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const owner = await project(base, 'owner');
    const spec = specFor(owner, join(base, 'storage'), join(base, 'coord'), { hold: true });
    const first = spawnAdmission(spec);
    expect((await first.outcome()).event).toBe('admitted');
    const second = spawnAdmission(spec);
    expect(await second.outcome()).toMatchObject({ event: 'refused', code: 'writer_busy' });
    await expect(second.release()).resolves.toBeUndefined();
    await first.release();
    const third = spawnAdmission(spec);
    expect((await third.outcome()).event).toBe('admitted');
    await third.release();
  });

  it('S07_reversed_target_order_cannot_deadlock_or_split_owner', { timeout: 120_000 }, async () => {
    const base = await sandbox();
    const [a, b] = [await project(base, 'ownerA'), await project(base, 'ownerB')];
    const coord = join(base, 'coord');
    for (let round = 0; round < 6; round += 1) {
      const d1 = join(base, `r${round}`, 'd1');
      const d2 = join(base, `r${round}`, 'd2');
      const childA = spawnAdmission({ projectRoot: a, rootDir: d1, vectorDbPath: d2, metadataDbPath: join(base, `r${round}`, 'ma', 'metadata.db'), coordinationRoot: coord, hold: true });
      const childB = spawnAdmission({ projectRoot: b, rootDir: d2, vectorDbPath: d1, metadataDbPath: join(base, `r${round}`, 'mb', 'metadata.db'), coordinationRoot: coord, hold: true });
      const outcomes = await Promise.all([childA.outcome(), childB.outcome()]);
      const winners = outcomes.filter((o) => o.event === 'admitted');
      expect(winners).toHaveLength(1);
      const winnerOwner = outcomes[0]?.event === 'admitted' ? a : b;
      for (const dir of [d1, d2]) {
        const claim = await readOwnerClaim(join(dir, DIRECTORY_CLAIM_FILENAME));
        expect(claim.state === 'present' && claim.claim.ownerProjectRoot).toBe(winnerOwner); // no split ownership
      }
      await Promise.all([
        outcomes[0]?.event === 'admitted' ? childA.release() : childA.exited,
        outcomes[1]?.event === 'admitted' ? childB.release() : childB.exited,
      ]);
    }
  });

  it('S07_symlink_alias_and_different_tmpdir_contend', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const owner = await project(base, 'owner');
    const storage = join(base, 'storage');
    await mkdir(storage);
    await symlink(storage, join(base, 'alias'), 'dir');
    const coord = join(base, 'coord');
    const holder = spawnAdmission(specFor(owner, storage, coord, { hold: true }), { ...process.env, TMPDIR: join(base, 'tmp-a') });
    expect((await holder.outcome()).event).toBe('admitted');
    const contender = spawnAdmission(specFor(owner, join(base, 'alias'), coord), { ...process.env, TMPDIR: join(base, 'tmp-b') });
    expect(await contender.outcome()).toMatchObject({ event: 'refused', code: 'writer_busy' });
    await holder.release();
  });

  it('S10_paused_live_writer_lease_cannot_be_stolen', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const owner = await project(base, 'owner');
    const coord = join(base, 'coord');
    const spec = specFor(owner, join(base, 'storage'), coord, { hold: true });
    const holder = spawnAdmission(spec);
    expect((await holder.outcome()).event).toBe('admitted');
    holder.proc.kill('SIGSTOP');
    const ancient = new Date('2000-01-01T00:00:00Z');
    for (const sub of ['writer', 'resource']) {
      for (const name of await readdir(join(coord, sub))) await utimes(join(coord, sub, name), ancient, ancient);
    }
    for (const file of claimFiles(join(base, 'storage'))) await utimes(file, ancient, ancient);
    const contender = spawnAdmission({ ...spec, hold: false });
    expect(await contender.outcome()).toMatchObject({ event: 'refused', code: 'writer_busy' }); // no mtime/TTL stealing
    holder.proc.kill('SIGCONT');
    await holder.release();
  });

  it('S10_crash_releases_kernel_lease_but_preserves_claim', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const owner = await project(base, 'owner');
    const spec = specFor(owner, join(base, 'storage'), join(base, 'coord'), { hold: true });
    const holder = spawnAdmission(spec);
    expect((await holder.outcome()).event).toBe('admitted');
    const before = await digest(...claimFiles(join(base, 'storage')));
    holder.proc.kill('SIGKILL');
    await holder.exited;
    expect(await digest(...claimFiles(join(base, 'storage')))).toEqual(before); // durable claims survive the crash
    const next = spawnAdmission({ ...spec, hold: false });
    expect((await next.outcome()).event).toBe('admitted'); // kernel released the crashed holder's lease
    await next.exited;
  });

  it('recovers_coordination_root_recreated_after_all_processes_stop', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const owner = await project(base, 'owner');
    const coord = join(base, 'coord');
    const spec = specFor(owner, join(base, 'storage'), coord);
    const first = spawnAdmission(spec);
    expect((await first.outcome()).event).toBe('admitted');
    await first.exited;
    await rm(coord, { recursive: true, force: true });

    const recreated = spawnAdmission(spec);
    expect(await recreated.outcome()).toMatchObject({ event: 'admitted' });
    await recreated.exited;
  });

  it('refuses_coordination_root_recreation_while_old_writer_is_live', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const owner = await project(base, 'owner');
    const coord = join(base, 'coord');
    const spec = specFor(owner, join(base, 'storage'), coord, { hold: true });
    const holder = spawnAdmission(spec);
    expect((await holder.outcome()).event).toBe('admitted');
    await rm(coord, { recursive: true, force: true });

    const contender = spawnAdmission({ ...spec, hold: false });
    expect(await contender.outcome()).toMatchObject({ event: 'refused', code: 'lock_unavailable' });
    await holder.release();
  });

  it('S10_crashed_claim_is_not_transferred', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const [a, b] = [await project(base, 'ownerA'), await project(base, 'ownerB')];
    const storage = join(base, 'storage');
    const coord = join(base, 'coord');
    const holder = spawnAdmission(specFor(a, storage, coord, { hold: true }));
    expect((await holder.outcome()).event).toBe('admitted');
    holder.proc.kill('SIGKILL');
    await holder.exited;
    const before = await digest(storage);
    const other = spawnAdmission(specFor(b, storage, coord));
    expect(await other.outcome()).toMatchObject({ event: 'refused', code: 'owner_conflict' });
    expect(await digest(storage)).toEqual(before);
  });
});

describe('nested same-owner overlap across processes (Task 3 fix round 1)', () => {
  it('S09_nested_descendant_targets_of_live_writer_are_rejected', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const owner = await project(base, 'owner');
    const coord = join(base, 'coord');
    const storageA = join(base, 'storage-a');
    const holder = spawnAdmission(specFor(owner, storageA, coord, { hold: true }));
    expect((await holder.outcome()).event).toBe('admitted');
    const before = await digest(storageA);
    // B: rootDir nested inside A's live vector directory.
    const b = spawnAdmission(specFor(owner, join(storageA, 'vectors', 'inner'), coord));
    expect(await b.outcome()).toMatchObject({ event: 'refused', code: 'writer_busy' });
    // C: distinct root, but vectorDbPath nested inside A's live vector directory.
    const c = spawnAdmission(specFor(owner, join(base, 'storage-c'), coord, { vectorDbPath: join(storageA, 'vectors', 'v2') }));
    expect(await c.outcome()).toMatchObject({ event: 'refused', code: 'writer_busy' });
    expect(await digest(storageA)).toEqual(before); // refused before any mkdir/claim inside A's tree
    await expect(lstat(join(base, 'storage-c'))).rejects.toThrow();
    await holder.release();
  });

  it('S09_nested_ancestor_target_of_live_writer_is_rejected', { timeout: 60_000 }, async () => {
    const base = await sandbox();
    const owner = await project(base, 'owner');
    const coord = join(base, 'coord');
    const outer = join(base, 'outer');
    // The outer tree is first claimed (and released) by the same owner, so claimed directories are not content-scanned.
    const seed = spawnAdmission(specFor(owner, outer, coord));
    expect((await seed.outcome()).event).toBe('admitted');
    await seed.exited;
    const inner = join(outer, 'inner');
    const holder = spawnAdmission(specFor(owner, inner, coord, { hold: true }));
    expect((await holder.outcome()).event).toBe('admitted');
    const ancestor = spawnAdmission(specFor(owner, outer, coord));
    expect(await ancestor.outcome()).toMatchObject({ event: 'refused', code: 'writer_busy' });
    await holder.release();
    const after = spawnAdmission(specFor(owner, outer, coord)); // overlap only excluded while the inner writer is live
    expect((await after.outcome()).event).toBe('admitted');
    await after.exited;
  });
});
