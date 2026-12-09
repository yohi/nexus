// Nexus #300: shared embedding cache location and path safety (design §5.2, §7.3, §14 F-001).
// Every unsafe or unverifiable condition yields `inactive(reason)`; this module never throws.
import { lstat, mkdir, realpath } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { isRemoteFilesystem, isWithin, verifyTrustedAncestors } from '../../server/storage-ownership/claims.js';
import { canonicalize } from '../../server/storage-ownership/targets.js';
import type { SharedEmbeddingCacheConfig, StorageConfig } from '../../types/index.js';
import { resolveRepositoryScope } from './repository-scope.js';

export const SHARED_ROOT_SUFFIX = join('nexus', 'shared-embeddings-v1');
export const SHARED_DATABASE_FILENAME = 'cache.db';

export type SharedInactiveReason =
  | 'scope_unavailable' | 'path_overlap' | 'insecure_path' | 'network_filesystem' | 'platform_unsupported';

export type SharedCacheLocation =
  | { status: 'ready'; directory: string; databasePath: string }
  | { status: 'inactive'; reason: SharedInactiveReason };

export interface SharedCacheLocationInput {
  readonly config: SharedEmbeddingCacheConfig;
  readonly projectRoot: string;
  readonly storage: StorageConfig;
  readonly coordinationRoot: string;
  readonly env: NodeJS.ProcessEnv;
}

export interface SharedCacheLocationDependencies {
  readonly isRemoteFilesystem?: (path: string) => boolean;
  readonly homeDirectory?: () => string;
}

class InactiveError extends Error {
  constructor(readonly reason: SharedInactiveReason) { super(reason); }
}

export function defaultSharedRoot(env: NodeJS.ProcessEnv, homeDirectory: string): string {
  const xdg = env.XDG_CACHE_HOME;
  const cacheHome = xdg !== undefined && isAbsolute(xdg) ? xdg : join(homeDirectory, '.cache');
  return join(cacheHome, SHARED_ROOT_SUFFIX);
}

const isFilesystemPath = (path: string): boolean => !path.includes('://');

async function assertOwnedDirectory(path: string, uid: number, privateMode: boolean): Promise<void> {
  const stat = await lstat(path);
  if (stat.isSymbolicLink() || !stat.isDirectory() || stat.uid !== uid) throw new InactiveError('insecure_path');
  if ((stat.mode & (privateMode ? 0o077 : 0o022)) !== 0) throw new InactiveError('insecure_path');
  if (await realpath(path) !== path) throw new InactiveError('insecure_path');
}

export async function resolveSharedCacheLocation(input: SharedCacheLocationInput,
  dependencies: SharedCacheLocationDependencies = {}): Promise<SharedCacheLocation> {
  try {
    if (typeof process.getuid !== 'function') throw new InactiveError('platform_unsupported');
    const uid = process.getuid();
    const scope = await resolveRepositoryScope(input.projectRoot);
    if (scope.status !== 'available') throw new InactiveError('scope_unavailable');

    const home = dependencies.homeDirectory?.() ?? userInfo().homedir;
    const root = input.config.directory ?? defaultSharedRoot(input.env, home);
    const requested = join(root, scope.repositoryId);
    let directory: string;
    try { directory = await canonicalize(requested, 'shared embedding cache directory'); }
    catch { throw new InactiveError('insecure_path'); }
    // A symlinked component makes the canonical path differ from the requested one.
    if (directory !== requested) throw new InactiveError('insecure_path');

    // Overlap is decided on canonical real paths before anything is created (F-001).
    const protectedPaths = [input.projectRoot, input.storage.rootDir, input.storage.metadataDbPath,
      input.storage.vectorDbPath, input.coordinationRoot, scope.commonDir].filter(isFilesystemPath);
    for (const path of protectedPaths) {
      const canonical = await canonicalize(path, 'protected path');
      if (isWithin(directory, canonical) || isWithin(canonical, directory)) throw new InactiveError('path_overlap');
    }

    const canonicalRoot = dirname(directory);
    await mkdir(canonicalRoot, { recursive: true, mode: 0o700 });
    try { verifyTrustedAncestors(dirname(canonicalRoot), uid); }
    catch { throw new InactiveError('insecure_path'); }
    await assertOwnedDirectory(canonicalRoot, uid, false);
    try { await mkdir(directory, { mode: 0o700 }); }
    catch (error) { if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error; }
    await assertOwnedDirectory(directory, uid, true);
    if ((dependencies.isRemoteFilesystem ?? isRemoteFilesystem)(directory)) throw new InactiveError('network_filesystem');
    return { status: 'ready', directory, databasePath: join(directory, SHARED_DATABASE_FILENAME) };
  } catch (error) {
    return { status: 'inactive', reason: error instanceof InactiveError ? error.reason : 'insecure_path' };
  }
}
