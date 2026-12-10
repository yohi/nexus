import { chmod, mkdir, mkdtemp, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  ClonePreconditionError,
  loadApprovedBlobs,
  loadApprovedTree,
  parseLsTree,
  resolveGitExecutable,
  runGit,
  verifyClonePreconditions,
} from '../../../../src/server/remote/git.js';
import { createRepo, git } from './git-fixture.js';

const cleanup: string[] = [];
afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const repo = async (files: Record<string, string> = { 'src/a.ts': 'export const a = 1;\n' }) => {
  const created = await createRepo(files);
  cleanup.push(created.root);
  return created;
};

const reasonOf = async (promise: Promise<unknown>): Promise<string | undefined> => {
  const error = await promise.catch((e: unknown) => e);
  return error instanceof ClonePreconditionError ? error.reason : undefined;
};

describe('git fixture', () => {
  it('creates a repository using an absolute git executable from PATH', async () => {
    const { root } = await createRepo({ 'src/a.ts': 'export const a = 1;\n' });
    cleanup.push(root);
    expect(git(root, 'rev-parse', '--is-inside-work-tree')).toBe('true');
  });
});

describe('verifyClonePreconditions', () => {
  it('accepts a clean clone at the approved commit', async () => {
    const { root, head } = await repo();
    await expect(verifyClonePreconditions(root, head)).resolves.toBeUndefined();
  });

  it('rejects a worktree', async () => {
    const { root, head } = await repo();
    const wt = path.join(path.dirname(root), `${path.basename(root)}-wt`);
    cleanup.push(wt);
    git(root, 'worktree', 'add', '-q', wt);
    expect(await reasonOf(verifyClonePreconditions(wt, head))).toBe('NOT_A_CLONE');
  });

  it('rejects HEAD mismatch', async () => {
    const { root, head } = await repo();
    await writeFile(path.join(root, 'b.ts'), 'b');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'next');
    expect(await reasonOf(verifyClonePreconditions(root, head))).toBe('HEAD_MISMATCH');
  });

  it('rejects modified, staged and untracked changes', async () => {
    const modified = await repo();
    await writeFile(path.join(modified.root, 'src/a.ts'), 'changed');
    expect(await reasonOf(verifyClonePreconditions(modified.root, modified.head))).toBe('DIRTY');

    const staged = await repo();
    await writeFile(path.join(staged.root, 'new.ts'), 'x');
    git(staged.root, 'add', 'new.ts');
    expect(await reasonOf(verifyClonePreconditions(staged.root, staged.head))).toBe('DIRTY');

    const untracked = await repo();
    await writeFile(path.join(untracked.root, 'untracked.ts'), 'x');
    expect(await reasonOf(verifyClonePreconditions(untracked.root, untracked.head))).toBe('DIRTY');
  });

  it('rejects forbidden local config keys', async () => {
    for (const [key, value] of [
      ['filter.x.clean', 'cat'],
      ['include.path', '/tmp/x'],
      ['includeIf.gitdir:/x/.path', '/tmp/x'],
      ['core.fsmonitor', 'true'],
      ['core.hooksPath', '/tmp/hooks'],
    ] as const) {
      const { root, head } = await repo();
      git(root, 'config', '--local', key, value);
      expect(await reasonOf(verifyClonePreconditions(root, head))).toBe('FORBIDDEN_GIT_CONFIG');
    }
  });

  it('does not execute repository hooks', async () => {
    const { root, head } = await repo();
    const marker = path.join(path.dirname(root), `${path.basename(root)}-hook-marker`);
    cleanup.push(marker);
    for (const hook of ['post-index-change', 'reference-transaction', 'pre-auto-gc']) {
      await writeFile(path.join(root, '.git', 'hooks', hook), `#!/bin/sh\ntouch ${marker}\n`, { mode: 0o755 });
    }
    const file = path.join(root, 'src/a.ts');
    const now = new Date(Date.now() + 5000);
    await utimes(file, now, now);
    await verifyClonePreconditions(root, head);
    await expect(stat(marker)).rejects.toThrow();
  });

  it('does not execute a fsmonitor configured in the global config', async () => {
    const { root, head } = await repo();
    const home = await mkdtemp(path.join(os.tmpdir(), 'nexus-remote-home-'));
    cleanup.push(home);
    const marker = path.join(home, 'marker');
    const script = path.join(home, 'fsmonitor.sh');
    await writeFile(script, `#!/bin/sh\ntouch ${marker}\n`, { mode: 0o755 });
    await writeFile(path.join(home, '.gitconfig'), `[core]\n\tfsmonitor = ${script}\n`);
    const previous = process.env.HOME;
    process.env.HOME = home;
    try {
      await verifyClonePreconditions(root, head);
    } finally {
      process.env.HOME = previous;
    }
    await expect(stat(marker)).rejects.toThrow();
  });
});

describe('parseLsTree / loadApprovedTree', () => {
  it('excludes symlinks and submodules', async () => {
    const { root } = await repo({ 'src/a.ts': 'a' });
    await symlink('src/a.ts', path.join(root, 'link.ts'));
    git(root, 'add', 'link.ts');
    git(root, 'update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},vendor/sub`);
    git(root, 'commit', '-q', '-m', 'links');
    const tree = await loadApprovedTree(root, git(root, 'rev-parse', 'HEAD'));
    expect([...tree.keys()]).toEqual(['src/a.ts']);
    expect(tree.get('src/a.ts')).toBe(git(root, 'rev-parse', 'HEAD:src/a.ts'));
  });

  it('round-trips names with spaces, tab, newline and non-ASCII', async () => {
    const names = ['a b.ts', 't\tab.ts', 'n\nl.ts', '日本.ts'];
    const { root, head } = await repo(Object.fromEntries(names.map((n) => [n, n])));
    const tree = await loadApprovedTree(root, head);
    expect([...tree.keys()].sort()).toEqual([...names].sort());
  });

  it('parses raw ls-tree -z output', () => {
    const oid = 'b'.repeat(40);
    const buffer = Buffer.from(`100644 blob ${oid}\tx.ts\x00100755 blob ${oid}\tbin/run\x00120000 blob ${oid}\tl\x00160000 commit ${oid}\ts\x00`);
    expect([...parseLsTree(buffer).keys()]).toEqual(['x.ts', 'bin/run']);
  });
});

describe('loadApprovedBlobs', () => {
  it('returns object-store contents for present blobs and omits missing ones', async () => {
    const { root, head } = await repo({ 'a.txt': 'alpha\n', 'b.bin': '\u0000\u0001binary\n' });
    const tree = await loadApprovedTree(root, head);
    const missing = 'f'.repeat(40);
    const blobs = await loadApprovedBlobs(root, [...tree.values(), missing]);
    expect(blobs.get(tree.get('a.txt') ?? '')?.toString('utf8')).toBe('alpha\n');
    expect(blobs.get(tree.get('b.bin') ?? '')).toEqual(Buffer.from('\u0000\u0001binary\n'));
    expect(blobs.has(missing)).toBe(false);
  });

  it('returns an empty map for no ids', async () => {
    const { root } = await repo();
    expect((await loadApprovedBlobs(root, [])).size).toBe(0);
  });
});

describe('resolveGitExecutable', () => {
  const fakeGitDir = async (): Promise<{ dir: string; marker: string }> => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'nexus-fake-git-'));
    cleanup.push(dir);
    const marker = path.join(dir, 'executed');
    await writeFile(path.join(dir, 'git'), `#!/bin/sh\ntouch '${marker}'\nexit 0\n`);
    await chmod(path.join(dir, 'git'), 0o755);
    return { dir, marker };
  };

  it('skips a git in a directory writable by the service user', async () => {
    const { dir } = await fakeGitDir();
    const resolved = await resolveGitExecutable(`${dir}${path.delimiter}/usr/bin${path.delimiter}/bin`);
    expect(path.isAbsolute(resolved)).toBe(true);
    expect(resolved.startsWith(dir)).toBe(false);
  });

  it('refuses when git exists only in writable or relative directories', async () => {
    const { dir } = await fakeGitDir();
    const empty = await mkdtemp(path.join(os.tmpdir(), 'nexus-empty-'));
    cleanup.push(empty);
    await mkdir(path.join(empty, 'sub'));
    await expect(resolveGitExecutable(`${dir}${path.delimiter}relative/bin${path.delimiter}${empty}`)).rejects.toThrow(/git/);
  });

  it('runGit never executes a git placed earlier in the inherited PATH', async () => {
    const { root } = await repo();
    const { dir, marker } = await fakeGitDir();
    const original = process.env.PATH;
    process.env.PATH = `${dir}${path.delimiter}${original ?? ''}`;
    try {
      expect((await runGit(root, ['rev-parse', '--show-object-format'])).toString('utf8').trim()).toBe('sha1');
    } finally {
      process.env.PATH = original;
    }
    await expect(stat(marker)).rejects.toThrow();
  });
});
