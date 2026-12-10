import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, lstat, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

const MAX_GIT_OUTPUT_BYTES = 256 * 1024 * 1024;
const OBJECT_ID = /^[0-9a-f]{40}$/;

const canAccess = (target: string, mode: number): Promise<boolean> => access(target, mode).then(() => true, () => false);

const resolvedGit = new Map<string, Promise<string>>();

async function findGit(searchPath: string): Promise<string> {
  for (const dir of searchPath.split(path.delimiter)) {
    if (dir === '' || !path.isAbsolute(dir)) continue;
    const candidate = path.join(dir, 'git');
    try {
      if (!(await stat(candidate)).isFile() || !(await canAccess(candidate, constants.X_OK))) continue;
      const real = await realpath(candidate);
      // A directory or file the service user can write could be swapped for another program (Sonar S4036).
      const writable = await Promise.all([dir, path.dirname(real), real].map((target) => canAccess(target, constants.W_OK)));
      if (writable.some(Boolean)) continue;
      return real;
    } catch {
      continue;
    }
  }
  throw new Error('git executable not found in a PATH directory that is absolute and not writable by the service user');
}

/**
 * Resolves the git executable once per PATH value: the first absolute PATH entry whose `git` is executable and whose
 * directory, real directory and real file are not writable by the service user. Relative entries are ignored.
 */
export function resolveGitExecutable(searchPath: string = process.env.PATH ?? ''): Promise<string> {
  let pending = resolvedGit.get(searchPath);
  if (pending === undefined) {
    pending = findGit(searchPath);
    pending.catch(() => resolvedGit.delete(searchPath));
    resolvedGit.set(searchPath, pending);
  }
  return pending;
}

/**
 * Runs git against the dedicated clone with every repository-configurable execution path disabled (design §6.5):
 * no system/global config, no attributes from the system, no replace objects, no fsmonitor, no hooks, no prompts.
 * The executable is an absolute, non-writable path and the child's PATH is fixed to its directory.
 */
export async function runGit(root: string, args: readonly string[], signal?: AbortSignal, input?: Buffer): Promise<Buffer> {
  const gitPath = await resolveGitExecutable();
  const env: NodeJS.ProcessEnv = {
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_TERMINAL_PROMPT: '0',
    PATH: path.dirname(gitPath),
  };
  if (process.env.HOME !== undefined) env.HOME = process.env.HOME;
  const fullArgs = [
    '--no-optional-locks',
    '-c', 'core.fsmonitor=false',
    '-c', 'core.hooksPath=/dev/null',
    '-c', `safe.directory=${root}`,
    '-C', root,
    ...args,
  ];
  return new Promise((resolve, reject) => {
    const child = execFile(
      gitPath,
      fullArgs,
      { env, encoding: 'buffer', maxBuffer: MAX_GIT_OUTPUT_BYTES, ...(signal === undefined ? {} : { signal }) },
      (error, stdout) => {
        if (error) {
          reject(new Error(`git ${args[0] ?? ''} failed`));
          return;
        }
        resolve(stdout);
      },
    );
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(input);
  });
}

/**
 * Reads approved blob contents from the clone's object store with one `git cat-file --batch` (design §6.5, Sonar
 * S4790): verification compares worktree bytes with these contents, so it does not rely on SHA-1 collision
 * resistance. Missing objects and non-blob objects are omitted; ids that are not 40-hex are never sent to git.
 */
export async function loadApprovedBlobs(root: string, objectIds: Iterable<string>): Promise<ReadonlyMap<string, Buffer>> {
  const ids = [...new Set([...objectIds].filter((id) => OBJECT_ID.test(id)))];
  const blobs = new Map<string, Buffer>();
  if (ids.length === 0) return blobs;
  const output = await runGit(root, ['cat-file', '--batch'], undefined, Buffer.from(`${ids.join('\n')}\n`));
  let offset = 0;
  while (offset < output.length) {
    const lineEnd = output.indexOf(0x0a, offset);
    if (lineEnd === -1) throw new Error('git cat-file output is truncated');
    const [id, type, sizeText] = output.subarray(offset, lineEnd).toString('utf8').split(' ');
    offset = lineEnd + 1;
    if (type === 'missing' || sizeText === undefined) continue;
    const size = Number(sizeText);
    if (!Number.isSafeInteger(size) || size < 0 || offset + size > output.length) throw new Error('git cat-file output is malformed');
    if (type === 'blob' && id !== undefined) blobs.set(id, Buffer.from(output.subarray(offset, offset + size)));
    offset += size + 1;
  }
  return blobs;
}

export type ClonePreconditionFailure =
  | 'NOT_A_CLONE'
  | 'OBJECT_FORMAT_UNSUPPORTED'
  | 'FORBIDDEN_GIT_CONFIG'
  | 'HEAD_MISMATCH'
  | 'DIRTY';

/** Startup refusal for the dedicated clone. The message names the rule only, never paths or file names. */
export class ClonePreconditionError extends Error {
  constructor(readonly reason: ClonePreconditionFailure) {
    super(`Workspace clone precondition failed: ${reason}`);
    this.name = 'ClonePreconditionError';
  }
}

const FORBIDDEN_CONFIG_KEY = /^(include\.|includeif\.|filter\.)|^core\.(fsmonitor|hookspath)$/i;

/** Verifies the dedicated clone is a plain, clean checkout of the approved commit (design §6.5). */
export async function verifyClonePreconditions(root: string, approvedCommit: string): Promise<void> {
  const gitDir = await lstat(path.join(root, '.git')).catch(() => null);
  if (gitDir === null || !gitDir.isDirectory()) throw new ClonePreconditionError('NOT_A_CLONE');

  const format = (await runGit(root, ['rev-parse', '--show-object-format'])).toString('utf8').trim();
  if (format !== 'sha1') throw new ClonePreconditionError('OBJECT_FORMAT_UNSUPPORTED');

  const keys = (await runGit(root, ['config', '--local', '--name-only', '--list'])).toString('utf8').split('\n');
  if (keys.some((key) => FORBIDDEN_CONFIG_KEY.test(key.trim()))) {
    throw new ClonePreconditionError('FORBIDDEN_GIT_CONFIG');
  }

  const head = (await runGit(root, ['rev-parse', 'HEAD'])).toString('utf8').trim();
  if (head !== approvedCommit) throw new ClonePreconditionError('HEAD_MISMATCH');

  const status = await runGit(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']);
  if (status.length > 0) throw new ClonePreconditionError('DIRTY');
}

/** Parses `git ls-tree -r -z --full-tree` output, keeping regular-file blobs only (no symlinks or submodules). */
export function parseLsTree(output: Buffer): ReadonlyMap<string, string> {
  const tree = new Map<string, string>();
  let start = 0;
  while (start < output.length) {
    let end = output.indexOf(0, start);
    if (end === -1) end = output.length;
    const record = output.subarray(start, end);
    start = end + 1;
    const tab = record.indexOf(0x09);
    if (tab === -1) continue;
    const [mode, type, oid] = record.subarray(0, tab).toString('utf8').split(' ');
    if (type !== 'blob' || (mode !== '100644' && mode !== '100755') || oid === undefined) continue;
    tree.set(record.subarray(tab + 1).toString('utf8'), oid);
  }
  return tree;
}

/** Loads the approved commit's regular-file tree: project-relative path → blob oid. */
export async function loadApprovedTree(root: string, commit: string): Promise<ReadonlyMap<string, string>> {
  return parseLsTree(await runGit(root, ['ls-tree', '-r', '-z', '--full-tree', commit]));
}
