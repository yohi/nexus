import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { resolveGitExecutable } from '../../../../src/server/remote/git.js';

// Fixture git runs the same resolved, non-writable executable as production with a fixed PATH (Sonar S4036).
const GIT_BIN = await resolveGitExecutable();
const GIT_ENV = {
  PATH: path.dirname(GIT_BIN),
  HOME: os.tmpdir(),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
};

export const git = (cwd: string, ...args: string[]): string =>
  execFileSync(GIT_BIN, args, { cwd, env: GIT_ENV, encoding: 'utf8' }).trim();

/** Creates a temporary repository with the given files committed; returns its real path and HEAD. */
export async function createRepo(files: Record<string, string>): Promise<{ root: string; head: string }> {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'nexus-remote-git-')));
  git(root, 'init', '-q', '-b', 'main');
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'fixture');
  return { root, head: git(root, 'rev-parse', 'HEAD') };
}
