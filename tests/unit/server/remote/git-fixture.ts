import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdir, mkdtemp, realpath, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

let gitBin: string | undefined;
let gitEnv: NodeJS.ProcessEnv | undefined;

// Test fixtures need an absolute executable but do not enforce production's writable-path policy.
async function findFixtureGit(searchPath: string = process.env.PATH ?? ''): Promise<string> {
  for (const dir of searchPath.split(path.delimiter)) {
    if (dir === '' || !path.isAbsolute(dir)) continue;
    const candidate = path.join(dir, 'git');
    try {
      if (!(await stat(candidate)).isFile()) continue;
      await access(candidate, constants.X_OK);
      return await realpath(candidate);
    } catch {
      continue;
    }
  }
  throw new Error('git executable not found in an absolute PATH directory');
}

async function initializeFixtureGit(): Promise<void> {
  if (gitBin !== undefined && gitEnv !== undefined) return;
  const resolved = await findFixtureGit();
  gitBin = resolved;
  gitEnv = {
    PATH: path.dirname(resolved),
    HOME: os.tmpdir(),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Fixture',
    GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  };
}

export const git = (cwd: string, ...args: string[]): string => {
  if (gitBin === undefined || gitEnv === undefined) {
    throw new Error('Fixture git is unavailable before createRepo initializes it');
  }
  return execFileSync(gitBin, args, { cwd, env: gitEnv, encoding: 'utf8' }).trim();
};

/** Creates a temporary repository with the given files committed; returns its real path and HEAD. */
export async function createRepo(files: Record<string, string>): Promise<{ root: string; head: string }> {
  await initializeFixtureGit();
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
