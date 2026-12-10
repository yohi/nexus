import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from '../../../../src/config/index.js';
import type { RemoteConfig } from '../../../../src/server/remote/config.js';
import {
  applyRemoteOverrides,
  assertRemoteEffectiveConfig,
  ensureStorageBinding,
  listIgnoredEntries,
  remoteRuntimeDir,
} from '../../../../src/server/remote/runtime-config.js';
import { DEFAULT_REMOTE_LIMITS } from '../../../../src/server/remote/types.js';
import { inspectStorageOwnership } from '../../../../src/server/storage-ownership/preflight.js';
import { resolveStorageOwnershipTargets } from '../../../../src/server/storage-ownership/targets.js';
import type { Config } from '../../../../src/types/index.js';
import { createRepo, git } from './git-fixture.js';

let base: string;
let root: string;
let storageRoot: string;

beforeEach(async () => {
  base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'nexus-remote-rc-')));
  root = path.join(base, 'clone');
  storageRoot = path.join(base, 'storage');
  await mkdir(root);
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const remote = (): RemoteConfig => ({
  schemaVersion: 1,
  workspace: { id: 'markview', root, approvedCommit: 'a'.repeat(40), contentScope: 'committed' },
  runtimeConfigPath: path.join(base, 'runtime.json'),
  storageRoot,
  listen: { port: 9300 },
  externalHost: 'node.example.ts.net',
  allowedOrigins: [],
  tokenFile: path.join(base, 'tokens.json'),
  limits: { ...DEFAULT_REMOTE_LIMITS, maxTopK: 20 },
  forbiddenPathProbes: [],
});

const loaded = async (file: Record<string, unknown> = {}): Promise<Config> => {
  await writeFile(path.join(base, 'runtime.json'), JSON.stringify({ embedding: { provider: 'test', dimensions: 8 }, ...file }));
  return loadConfig({ projectRoot: root, configFilePath: path.join(base, 'runtime.json'), env: {}, transportMode: 'v2-http' });
};

describe('applyRemoteOverrides / assertRemoteEffectiveConfig', () => {
  it('forces storage under storageRoot, LSP off, shared cache off, limits and extra ignores', async () => {
    const config = applyRemoteOverrides(
      await loaded({ lsp: { enabled: true }, embeddingCache: { shared: { enabled: true } } }),
      remote(),
      ['secret.log', 'build/'],
    );
    // The binding marker lives in storageRoot itself; Nexus's storage-ownership claims cover storageRoot/runtime.
    expect(config.storage.rootDir).toBe(path.join(storageRoot, 'runtime'));
    expect(remoteRuntimeDir(storageRoot)).toBe(path.join(storageRoot, 'runtime'));
    expect(config.storage.metadataDbPath).toBe(path.join(storageRoot, 'runtime', 'metadata.db'));
    expect(config.storage.vectorDbPath).toBe(path.join(storageRoot, 'runtime', 'vectors'));
    expect(config.lsp.enabled).toBe(false);
    expect(config.embeddingCache?.shared.enabled ?? false).toBe(false);
    expect(config.http?.maxTopK).toBe(20);
    expect(config.http?.maxResultsLimit).toBe(DEFAULT_REMOTE_LIMITS.maxResults);
    expect(config.watcher.ignorePaths).toEqual(expect.arrayContaining(['secret.log', 'build/', '.env']));
    await expect(assertRemoteEffectiveConfig(config, remote())).resolves.toBeUndefined();
  });

  it('rejects a config whose storage, LSP or shared cache escaped the overrides', async () => {
    const good = applyRemoteOverrides(await loaded(), remote(), []);
    const inRuntimePrefixDirectory = {
      ...good,
      storage: {
        ...good.storage,
        metadataDbPath: path.join(remoteRuntimeDir(storageRoot), '..data', 'metadata.db'),
      },
    };
    await expect(assertRemoteEffectiveConfig(inRuntimePrefixDirectory, remote())).resolves.toBeUndefined();

    const cases: Config[] = [
      { ...good, storage: { ...good.storage, metadataDbPath: path.join(root, '.nexus', 'metadata.db') } },
      { ...good, storage: { ...good.storage, rootDir: path.join(root, '.nexus') } },
      { ...good, storage: { ...good.storage, rootDir: storageRoot } },
      { ...good, lsp: { ...good.lsp, enabled: true } },
      { ...good, embeddingCache: { shared: { enabled: true, directory: null, maxBytes: 1, maxUnusedDays: 1 } } },
      { ...good, projectRoot: base },
      { ...good, embedding: { ...good.embedding, provider: 'openai-compat' } },
    ];
    for (const config of cases) await expect(assertRemoteEffectiveConfig(config, remote())).rejects.toThrow();
  });

  it('the runtime config file cannot point Ollama at a non-loopback host', async () => {
    await expect(loaded({ embedding: { provider: 'ollama', baseUrl: 'http://192.0.2.10:11434', dimensions: 8 } })).rejects.toThrow(/loopback/);
  });
});

describe('ensureStorageBinding', () => {
  const binding = { workspaceId: 'markview', approvedCommit: 'a'.repeat(40) };

  it('creates the marker for a new storage root and accepts it on restart', async () => {
    await ensureStorageBinding(storageRoot, binding);
    expect(JSON.parse(await readFile(path.join(storageRoot, 'remote-binding.json'), 'utf8'))).toEqual({ schemaVersion: 1, ...binding });
    expect(await readdir(storageRoot)).toEqual(['remote-binding.json']);
    await expect(ensureStorageBinding(storageRoot, binding)).resolves.toBeUndefined();
  });

  it('keeps the binding marker outside the writer-admitted runtime storage', async () => {
    await ensureStorageBinding(storageRoot, binding);
    const config = applyRemoteOverrides(await loaded(), remote(), []);
    const preflight = await inspectStorageOwnership(await resolveStorageOwnershipTargets(config));

    expect(config.storage.rootDir).toBe(path.join(storageRoot, 'runtime'));
    expect(preflight.disposition).toBe('unclaimed-clean');
  });

  it('refuses storage bound to another commit or workspace and never deletes it', async () => {
    await ensureStorageBinding(storageRoot, binding);
    await writeFile(path.join(storageRoot, 'metadata.db'), 'x');
    await expect(ensureStorageBinding(storageRoot, { ...binding, approvedCommit: 'b'.repeat(40) })).rejects.toThrow(/approved commit/);
    await expect(ensureStorageBinding(storageRoot, { ...binding, workspaceId: 'other' })).rejects.toThrow(/workspace/);
    expect(await readFile(path.join(storageRoot, 'metadata.db'), 'utf8')).toBe('x');
  });

  it('refuses non-empty storage without a marker', async () => {
    await mkdir(storageRoot);
    await writeFile(path.join(storageRoot, 'metadata.db'), 'x');
    await expect(ensureStorageBinding(storageRoot, binding)).rejects.toThrow(/marker/);
  });
});

describe('listIgnoredEntries', () => {
  it('lists ignored untracked entries on disk', async () => {
    const repo = await createRepo({ '.gitignore': 'secret.log\nbuild/\n', 'src/a.ts': 'a' });
    try {
      await writeFile(path.join(repo.root, 'secret.log'), 's');
      await mkdir(path.join(repo.root, 'build'));
      await writeFile(path.join(repo.root, 'build', 'out.js'), 'o');
      git(repo.root, 'status');
      expect((await listIgnoredEntries(repo.root)).sort()).toEqual(['build/', 'secret.log']);
    } finally {
      await rm(repo.root, { recursive: true, force: true });
    }
  });
});
