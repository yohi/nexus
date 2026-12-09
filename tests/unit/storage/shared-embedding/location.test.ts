import { chmod, lstat, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SHARED_EMBEDDING_CACHE } from '../../../../src/config/shared-embedding-defaults.js';
import { defaultSharedRoot, resolveSharedCacheLocation } from '../../../../src/storage/shared-embedding/location.js';
import type { StorageConfig } from '../../../../src/types/index.js';

let base: string;
let repo: string;
let storage: StorageConfig;
let coordinationRoot: string;

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), 'nexus-shared-location-')));
  repo = join(base, 'repo');
  await mkdir(join(repo, '.git', 'objects'), { recursive: true });
  await writeFile(join(repo, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  storage = { rootDir: join(repo, '.nexus'), metadataDbPath: join(repo, '.nexus', 'metadata.db'), vectorDbPath: join(repo, '.nexus', 'vectors') };
  coordinationRoot = join(base, 'state', 'nexus-ownership-v1');
});
afterEach(async () => { await rm(base, { recursive: true, force: true }); });

const resolveWith = (directory: string | null, overrides: Partial<Parameters<typeof resolveSharedCacheLocation>[0]> = {},
  dependencies?: Parameters<typeof resolveSharedCacheLocation>[1]) =>
  resolveSharedCacheLocation({ config: { ...DEFAULT_SHARED_EMBEDDING_CACHE, enabled: true, directory }, projectRoot: repo,
    storage, coordinationRoot, env: {}, ...overrides }, dependencies);

describe('defaultSharedRoot', () => {
  it('uses XDG_CACHE_HOME when set, else ~/.cache', () => {
    expect(defaultSharedRoot({ XDG_CACHE_HOME: '/x/cache' }, '/home/u')).toBe('/x/cache/nexus/shared-embeddings-v1');
    expect(defaultSharedRoot({}, '/home/u')).toBe('/home/u/.cache/nexus/shared-embeddings-v1');
    expect(defaultSharedRoot({ XDG_CACHE_HOME: 'relative' }, '/home/u')).toBe('/home/u/.cache/nexus/shared-embeddings-v1');
  });
});

describe('resolveSharedCacheLocation', () => {
  it('creates <root>/<repositoryId> with 0700 and returns cache.db inside it', async () => {
    const location = await resolveWith(join(base, 'shared'));
    expect(location.status).toBe('ready');
    if (location.status !== 'ready') return;
    expect(location.directory).toMatch(new RegExp(`^${join(base, 'shared')}/[0-9a-f]{64}$`));
    expect(location.databasePath).toBe(join(location.directory, 'cache.db'));
    expect((await lstat(location.directory)).mode & 0o777).toBe(0o700);
  });

  it('rejects overlap with project, storage, coordination root or git dir before creating anything', async () => {
    for (const directory of [join(repo, 'sub'), join(repo, '.nexus', 'cache'), join(coordinationRoot, 'x'), join(repo, '.git', 'nexus')]) {
      await expect(resolveWith(directory)).resolves.toEqual({ status: 'inactive', reason: 'path_overlap' });
    }
    await expect(lstat(join(repo, 'sub'))).rejects.toThrow();
    await expect(lstat(join(coordinationRoot, 'x'))).rejects.toThrow();
  });

  it('ignores memory vector storage in overlap checks', async () => {
    storage = { ...storage, vectorDbPath: 'memory://' };
    await expect(resolveWith(join(base, 'shared'))).resolves.toMatchObject({ status: 'ready' });
  });

  it('rejects a symlinked component', async () => {
    await mkdir(join(base, 'real'));
    await symlink(join(base, 'real'), join(base, 'alias'));
    await expect(resolveWith(join(base, 'alias', 'shared'))).resolves.toEqual({ status: 'inactive', reason: 'insecure_path' });
  });

  it('rejects a repository directory accessible by group or others', async () => {
    const first = await resolveWith(join(base, 'shared'));
    if (first.status !== 'ready') throw new Error('expected ready');
    await chmod(first.directory, 0o750);
    await expect(resolveWith(join(base, 'shared'))).resolves.toEqual({ status: 'inactive', reason: 'insecure_path' });
  });

  it('rejects a root writable by others', async () => {
    await mkdir(join(base, 'shared'));
    await chmod(join(base, 'shared'), 0o777);
    await expect(resolveWith(join(base, 'shared'))).resolves.toEqual({ status: 'inactive', reason: 'insecure_path' });
  });

  it('maps a network filesystem to network_filesystem', async () => {
    await expect(resolveWith(join(base, 'shared'), {}, { isRemoteFilesystem: () => true }))
      .resolves.toEqual({ status: 'inactive', reason: 'network_filesystem' });
  });

  it('reports scope_unavailable for a non-Git project', async () => {
    await rm(join(repo, '.git'), { recursive: true });
    await writeFile(join(repo, '.git'), 'not a gitfile\n');
    await expect(resolveWith(join(base, 'shared'))).resolves.toEqual({ status: 'inactive', reason: 'scope_unavailable' });
  });
});
