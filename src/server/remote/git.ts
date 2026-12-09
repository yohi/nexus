import { execFile } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import path from 'node:path';

const MAX_GIT_OUTPUT_BYTES = 256 * 1024 * 1024;

/**
 * Runs git against the dedicated clone with every repository-configurable execution path disabled (design §6.5):
 * no system/global config, no attributes from the system, no replace objects, no fsmonitor, no hooks, no prompts.
 */
export function runGit(root: string, args: readonly string[], signal?: AbortSignal): Promise<Buffer> {
  const env: NodeJS.ProcessEnv = {
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_TERMINAL_PROMPT: '0',
  };
  if (process.env.PATH !== undefined) env.PATH = process.env.PATH;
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
    execFile(
      'git',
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
  });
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
