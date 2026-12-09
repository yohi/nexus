import { constants, type Stats } from 'node:fs';
import { lstat as fsLstat, open as fsOpen, stat } from 'node:fs/promises';
import path from 'node:path';

import { isRemoteToolName, REMOTE_ID_PATTERN, REMOTE_TOOL_ALLOWLIST, type RemotePrincipal, type RemoteToolName } from './types.js';

export interface TokenEntry {
  readonly id: string;
  readonly sha256: Buffer;
  readonly principal: RemotePrincipal;
}

/** Token file refusal. Messages name the rule and entry index only, never hashes or tokens. */
export class TokenFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TokenFileError';
  }
}

/** Test seam: replaceable filesystem operations. */
export interface TokenFileOps {
  readonly lstat?: (target: string) => Promise<Stats>;
}

const ENTRY_KEYS = ['id', 'sha256', 'workspaces', 'tools', 'notAfter'];

const fail = (message: string): never => {
  throw new TokenFileError(message);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Loads the token file from the path exactly as specified (design §6.2, F-004): the final component must not be a
 * symlink, and all checks and the read are pinned to one descriptor opened with O_NOFOLLOW.
 */
export async function loadTokenFile(
  specifiedPath: string,
  ctx: { readonly workspaceIds: ReadonlySet<string>; readonly uid: number },
  ops: TokenFileOps = {},
): Promise<readonly TokenEntry[]> {
  const lstatImpl = ops.lstat ?? fsLstat;
  let parent: Stats;
  try {
    parent = await stat(path.dirname(specifiedPath));
  } catch {
    return fail('Token file directory is not accessible');
  }
  if (!parent.isDirectory() || (parent.uid !== ctx.uid && parent.uid !== 0) || (parent.mode & 0o022) !== 0) {
    fail('Token file directory must be owned by the service user or root and not group/other writable');
  }
  let linkStat: Stats;
  try {
    linkStat = await lstatImpl(specifiedPath);
  } catch {
    return fail('Token file is not accessible');
  }
  if (linkStat.isSymbolicLink() || !linkStat.isFile()) fail('Token file must be a regular file, not a symlink');

  let handle;
  try {
    handle = await fsOpen(specifiedPath, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return fail('Token file must be a regular file, not a symlink');
  }
  let raw: string;
  try {
    const fdStat = await handle.stat();
    if (!fdStat.isFile()) fail('Token file must be a regular file, not a symlink');
    if (fdStat.dev !== linkStat.dev || fdStat.ino !== linkStat.ino) fail('Token file changed while it was being checked');
    if (fdStat.uid !== ctx.uid) fail('Token file owner must be the service user');
    if ((fdStat.mode & 0o077) !== 0) fail('Token file permission must not grant group or other access');
    raw = await handle.readFile({ encoding: 'utf8' });
  } finally {
    await handle.close();
  }
  return parseTokenFile(raw, ctx.workspaceIds);
}

function parseTokenFile(raw: string, workspaceIds: ReadonlySet<string>): readonly TokenEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return fail('Token file is not valid JSON');
  }
  if (!isRecord(parsed)) return fail('Token file must be a JSON object');
  for (const key of Object.keys(parsed)) {
    if (key !== 'schemaVersion' && key !== 'tokens') fail(`Token file has an unknown key: ${key}`);
  }
  if (parsed.schemaVersion !== 1) fail('Token file schemaVersion must be 1');
  if (!Array.isArray(parsed.tokens) || parsed.tokens.length === 0) fail('Token file must contain at least one token entry');

  const ids = new Set<string>();
  const hashes = new Set<string>();
  const entries: TokenEntry[] = [];
  (parsed.tokens as unknown[]).forEach((value, index) => {
    const at = `entry ${String(index)}`;
    if (!isRecord(value)) fail(`Token file ${at} must be an object`);
    const entry = value as Record<string, unknown>;
    for (const key of Object.keys(entry)) {
      if (!ENTRY_KEYS.includes(key)) fail(`Token file ${at} has an unknown key: ${key}`);
    }
    const id = entry.id;
    if (typeof id !== 'string' || !REMOTE_ID_PATTERN.test(id)) return fail(`Token file ${at} has an invalid id`);
    if (ids.has(id)) fail(`Token file ${at} has a duplicate id`);
    ids.add(id);
    const sha = entry.sha256;
    if (typeof sha !== 'string' || !/^[0-9a-f]{64}$/.test(sha)) return fail(`Token file ${at} has an invalid sha256`);
    if (hashes.has(sha)) fail(`Token file ${at} has a duplicate hash`);
    hashes.add(sha);
    const workspaces = entry.workspaces;
    if (!Array.isArray(workspaces) || workspaces.length === 0) return fail(`Token file ${at} must list workspaces`);
    for (const workspace of workspaces as unknown[]) {
      if (typeof workspace !== 'string' || !workspaceIds.has(workspace)) fail(`Token file ${at} names an unknown workspace`);
    }
    let tools: RemoteToolName[] = [...REMOTE_TOOL_ALLOWLIST];
    if (entry.tools !== undefined) {
      if (!Array.isArray(entry.tools) || entry.tools.length === 0) return fail(`Token file ${at} has an invalid tool list`);
      tools = [];
      for (const tool of entry.tools as unknown[]) {
        if (!isRemoteToolName(tool)) return fail(`Token file ${at} names a tool outside the remote allowlist`);
        tools.push(tool);
      }
    }
    let notAfter: Date | undefined;
    if (entry.notAfter !== undefined) {
      const rawNotAfter = typeof entry.notAfter === 'string' ? entry.notAfter : '';
      const parsedDate = new Date(rawNotAfter);
      if (Number.isNaN(parsedDate.getTime()) || !/^\d{4}-\d{2}-\d{2}T/.test(rawNotAfter)) {
        return fail(`Token file ${at} has an invalid notAfter`);
      }
      notAfter = parsedDate;
    }
    entries.push(Object.freeze({
      id,
      sha256: Buffer.from(sha, 'hex'),
      principal: Object.freeze({
        id,
        workspaces: new Set(workspaces as string[]),
        tools: new Set(tools),
        ...(notAfter === undefined ? {} : { notAfter }),
      }),
    }));
  });
  return Object.freeze(entries);
}
