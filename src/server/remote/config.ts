import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

import { DEFAULT_REMOTE_LIMITS, REMOTE_ID_PATTERN, type RemoteLimits } from './types.js';

/** Remote configuration (design §8). Paths other than `workspace.root` are kept exactly as specified. */
export interface RemoteConfig {
  readonly schemaVersion: 1;
  readonly workspace: {
    readonly id: string;
    readonly root: string;
    readonly approvedCommit: string;
    readonly contentScope: 'committed';
  };
  readonly runtimeConfigPath: string;
  readonly storageRoot: string;
  readonly listen: { readonly port: number };
  readonly externalHost: string;
  readonly allowedOrigins: readonly string[];
  readonly tokenFile: string;
  readonly limits: RemoteLimits;
  readonly forbiddenPathProbes: readonly string[];
}

/** Startup refusal. Messages name the offending key or check, never file contents. */
export class RemoteConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RemoteConfigError';
  }
}

const TOP_KEYS = [
  'schemaVersion', 'workspace', 'runtimeConfigPath', 'storageRoot', 'listen', 'externalHost',
  'allowedOrigins', 'tokenFile', 'limits', 'forbiddenPathProbes',
] as const;
const WORKSPACE_KEYS = ['id', 'root', 'approvedCommit', 'contentScope'] as const;
const LISTEN_KEYS = ['port'] as const;
const LIMIT_KEYS = Object.keys(DEFAULT_REMOTE_LIMITS) as (keyof RemoteLimits)[];
const HOST_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const fail = (message: string): never => {
  throw new RemoteConfigError(message);
};

const assertKeys = (value: Record<string, unknown>, allowed: readonly string[], prefix: string): void => {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail(`Unknown remote config key: ${prefix}${key}`);
  }
};

const requireObject = (value: unknown, key: string): Record<string, unknown> =>
  isRecord(value) ? value : fail(`Remote config ${key} must be an object`);

const requireAbsolutePath = (value: unknown, key: string): string => {
  if (typeof value !== 'string' || value.trim() === '' || !path.isAbsolute(value)) {
    return fail(`Remote config ${key} must be an absolute path`);
  }
  return path.normalize(value);
};

const isInside = (child: string, parent: string): boolean => {
  const relative = path.relative(parent, child);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

/** Canonicalises the nearest existing ancestor of `target` and re-appends the missing tail. */
const canonicalOf = async (target: string): Promise<string> => {
  const missing: string[] = [];
  let current = target;
  for (;;) {
    try {
      const resolved = await realpath(current);
      return path.join(resolved, ...missing.reverse());
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return target;
      missing.push(path.basename(current));
      current = parent;
    }
  }
};

const parseLimits = (value: unknown): RemoteLimits => {
  if (value === undefined) return DEFAULT_REMOTE_LIMITS;
  const record = requireObject(value, 'limits');
  assertKeys(record, LIMIT_KEYS, 'limits.');
  const limits: Record<string, number> = { ...DEFAULT_REMOTE_LIMITS };
  for (const key of LIMIT_KEYS) {
    const raw = record[key];
    if (raw === undefined) continue;
    if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > DEFAULT_REMOTE_LIMITS[key]) {
      fail(`Remote config limits.${key} must be an integer between 1 and ${String(DEFAULT_REMOTE_LIMITS[key])}`);
    }
    limits[key] = raw as number;
  }
  return Object.freeze(limits) as unknown as RemoteLimits;
};

const parseStringArray = (value: unknown, key: string, validate: (item: string) => boolean): readonly string[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return fail(`Remote config ${key} must be an array of valid strings`);
  const items: string[] = [];
  for (const item of value as unknown[]) {
    if (typeof item !== 'string' || !validate(item)) return fail(`Remote config ${key} must be an array of valid strings`);
    items.push(item);
  }
  return Object.freeze(items);
};

export async function loadRemoteConfig(configPath: string): Promise<RemoteConfig> {
  let raw: string;
  try {
    raw = await readFile(configPath, 'utf8');
  } catch {
    return fail('Remote config file is not readable');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return fail('Remote config file is not valid JSON');
  }
  const top = requireObject(parsed, 'root');
  assertKeys(top, TOP_KEYS, '');
  if (top.schemaVersion !== 1) fail('Remote config schemaVersion must be 1');

  const workspace = requireObject(top.workspace, 'workspace');
  assertKeys(workspace, WORKSPACE_KEYS, 'workspace.');
  if (typeof workspace.id !== 'string' || !REMOTE_ID_PATTERN.test(workspace.id)) fail('Remote config workspace.id is invalid');
  if (typeof workspace.approvedCommit !== 'string' || !/^[0-9a-f]{40}$/.test(workspace.approvedCommit)) {
    fail('Remote config workspace.approvedCommit must be a 40-character lowercase hex commit id');
  }
  if (workspace.contentScope !== undefined && workspace.contentScope !== 'committed') {
    fail('Remote config workspace.contentScope must be "committed"');
  }
  const rootInput = requireAbsolutePath(workspace.root, 'workspace.root');
  let root: string;
  try {
    root = await realpath(rootInput);
    if (!(await stat(root)).isDirectory()) throw new Error('not a directory');
  } catch {
    return fail('Remote config workspace.root must be an existing directory');
  }

  const listen = requireObject(top.listen, 'listen');
  assertKeys(listen, LISTEN_KEYS, 'listen.');
  if (typeof listen.port !== 'number' || !Number.isInteger(listen.port) || listen.port < 1 || listen.port > 65535) {
    fail('Remote config listen.port must be an integer between 1 and 65535');
  }

  if (typeof top.externalHost !== 'string' || !HOST_PATTERN.test(top.externalHost)) {
    fail('Remote config externalHost must be a bare hostname');
  }

  const runtimeConfigPath = requireAbsolutePath(top.runtimeConfigPath, 'runtimeConfigPath');
  const storageRoot = requireAbsolutePath(top.storageRoot, 'storageRoot');
  const tokenFile = requireAbsolutePath(top.tokenFile, 'tokenFile');

  let runtimeConfigCanonical: string;
  try {
    runtimeConfigCanonical = await realpath(runtimeConfigPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      return fail('Remote config runtimeConfigPath cannot be resolved');
    }
    runtimeConfigCanonical = await canonicalOf(runtimeConfigPath);
  }
  if (isInside(runtimeConfigPath, root) || isInside(runtimeConfigCanonical, root)) {
    fail('Remote config runtimeConfigPath must be outside the workspace root');
  }
  if (isInside(await canonicalOf(path.dirname(tokenFile)), root)) {
    fail('Remote config tokenFile must be outside the workspace root');
  }
  const storageCanonical = await canonicalOf(storageRoot);
  if (isInside(storageCanonical, root) || isInside(root, storageCanonical)) {
    fail('Remote config storageRoot must be outside the workspace root and must not contain it');
  }

  const allowedOrigins = parseStringArray(top.allowedOrigins, 'allowedOrigins', (item) => {
    try {
      return new URL(item).origin === item;
    } catch {
      return false;
    }
  });
  const forbiddenPathProbes = parseStringArray(top.forbiddenPathProbes, 'forbiddenPathProbes', (item) => path.isAbsolute(item));

  return Object.freeze({
    schemaVersion: 1,
    workspace: Object.freeze({
      id: workspace.id as string,
      root,
      approvedCommit: workspace.approvedCommit as string,
      contentScope: 'committed' as const,
    }),
    runtimeConfigPath,
    storageRoot,
    listen: Object.freeze({ port: listen.port as number }),
    externalHost: (top.externalHost as string).toLowerCase(),
    allowedOrigins,
    tokenFile,
    limits: parseLimits(top.limits),
    forbiddenPathProbes,
  });
}
