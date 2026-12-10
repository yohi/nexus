import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { assertHttpV2Constraints } from '../../config/index.js';
import type { Config } from '../../types/index.js';
import { RemoteConfigError, type RemoteConfig } from './config.js';
import { runGit } from './git.js';

const BINDING_FILE = 'remote-binding.json';

/**
 * Nexus storage directory inside `storageRoot` (ledger ruling): the binding marker sits in `storageRoot` itself, and
 * the existing storage-ownership claims cover only this subdirectory, so the marker is never an "unexplained entry".
 */
export const remoteRuntimeDir = (storageRoot: string): string => path.join(storageRoot, 'runtime');

const isInside = (child: string, parent: string): boolean => {
  const relative = path.relative(parent, child);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

/**
 * Forced remote overrides applied after `loadConfig` (design §5.4): storage under `storageRoot`, LSP disabled, shared
 * embedding cache disabled, v2 limits from the remote config, and extra ignore paths so files outside the approved
 * tree (ignored local files, denied tracked files) are never indexed.
 */
export function applyRemoteOverrides(config: Config, remote: RemoteConfig, extraIgnorePaths: readonly string[]): Config {
  const http = config.http ?? { host: '127.0.0.1', maxTopK: remote.limits.maxTopK, maxResultsLimit: remote.limits.maxResults };
  const ignorePaths = [...(config.watcher.ignorePaths ?? [])];
  const runtimeDir = remoteRuntimeDir(remote.storageRoot);
  for (const entry of extraIgnorePaths) if (!ignorePaths.includes(entry)) ignorePaths.push(entry);
  const overridden: Config = {
    ...config,
    storage: {
      ...config.storage,
      rootDir: runtimeDir,
      metadataDbPath: path.join(runtimeDir, 'metadata.db'),
      vectorDbPath: path.join(runtimeDir, 'vectors'),
    },
    lsp: { ...config.lsp, enabled: false },
    watcher: { ...config.watcher, ignorePaths },
    http: { ...http, maxTopK: remote.limits.maxTopK, maxResultsLimit: remote.limits.maxResults },
  };
  if (config.embeddingCache !== undefined) {
    overridden.embeddingCache = { shared: { ...config.embeddingCache.shared, enabled: false } };
  }
  return overridden;
}

/** Checks the final effective configuration (Owner note "実効設定の確認"); any deviation refuses startup. */
export async function assertRemoteEffectiveConfig(config: Config, remote: RemoteConfig): Promise<void> {
  const fail = (rule: string): never => {
    throw new RemoteConfigError(`Remote effective configuration rejected: ${rule}`);
  };
  if (path.resolve(config.projectRoot) !== remote.workspace.root) fail('project root is not the workspace root');
  const runtimeDir = remoteRuntimeDir(remote.storageRoot);
  if (path.resolve(config.storage.rootDir) !== runtimeDir) fail('storage root is not the dedicated storageRoot runtime directory');
  for (const target of [config.storage.metadataDbPath, config.storage.vectorDbPath]) {
    if (!isInside(path.resolve(target), runtimeDir)) fail('a storage path is outside the dedicated storage directory');
  }
  if (config.lsp.enabled) fail('LSP must be disabled');
  if (config.embeddingCache?.shared.enabled === true) fail('the shared embedding cache must be disabled');
  if (config.embedding.provider !== 'ollama' && config.embedding.provider !== 'test') fail('the embedding provider must be local');
  try {
    await assertHttpV2Constraints(config);
  } catch {
    fail('local-only HTTP v2 constraints are not met');
  }
}

/**
 * Storage binding marker (ledger ruling): storage is tied to one workspace id and approved commit. A mismatch or a
 * non-empty storage root without a marker refuses startup; nothing is deleted automatically.
 */
export async function ensureStorageBinding(
  storageRoot: string,
  binding: { readonly workspaceId: string; readonly approvedCommit: string },
): Promise<void> {
  const markerPath = path.join(storageRoot, BINDING_FILE);
  let raw: string | undefined;
  try {
    raw = await readFile(markerPath, 'utf8');
  } catch {
    raw = undefined;
  }
  if (raw === undefined) {
    const entries = await readdir(storageRoot).catch(() => [] as string[]);
    if (entries.length > 0) {
      throw new RemoteConfigError('Storage root is not empty and has no remote binding marker; clear it manually');
    }
    await mkdir(storageRoot, { recursive: true, mode: 0o700 });
    await writeFile(markerPath, `${JSON.stringify({ schemaVersion: 1, ...binding })}\n`, { mode: 0o600, flag: 'wx' });
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new RemoteConfigError('Storage remote binding marker is not valid JSON');
  }
  const marker = parsed as { schemaVersion?: unknown; workspaceId?: unknown; approvedCommit?: unknown };
  if (marker.schemaVersion !== 1) throw new RemoteConfigError('Storage remote binding marker has an unsupported schemaVersion');
  if (marker.workspaceId !== binding.workspaceId) {
    throw new RemoteConfigError('Storage is bound to another workspace; clear it manually');
  }
  if (marker.approvedCommit !== binding.approvedCommit) {
    throw new RemoteConfigError('Storage was built for another approved commit; clear it manually');
  }
}

/** Ignored untracked entries present on disk (directories end with '/'). They are excluded from indexing. */
export async function listIgnoredEntries(root: string): Promise<string[]> {
  const output = await runGit(root, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory']);
  return output.toString('utf8').split('\0').filter((entry) => entry.length > 0);
}
