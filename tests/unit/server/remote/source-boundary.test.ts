import { mkdir, rename, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { loadApprovedTree } from '../../../../src/server/remote/git.js';
import { createSourceBoundary, isDeniedPath, type SourceBoundary } from '../../../../src/server/remote/source-boundary.js';
import { createRepo, git } from './git-fixture.js';

const cleanup: string[] = [];
afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const FILES = {
  'src/a.ts': 'export const a = 1;\nexport const b = 2;\n',
  'src/b.ts': 'b\n',
  '.env': 'SECRET=1\n',
  'docs/日本.md': '一行目\n二行目\n',
};

const setup = async (): Promise<{ root: string; boundary: SourceBoundary; mismatches: () => number }> => {
  const { root, head } = await createRepo(FILES);
  cleanup.push(root);
  let count = 0;
  const boundary = await createSourceBoundary({
    root,
    approvedTree: await loadApprovedTree(root, head),
    onMismatch: () => {
      count += 1;
    },
  });
  return { root, boundary, mismatches: () => count };
};

describe('isDeniedPath', () => {
  it.each(['.env', 'src/.env', '.Env.local', '.ENV', '.git/config', 'x/.git/y', '.nexus/metadata.db', '.nexus.json'])(
    'denies %s',
    (p) => expect(isDeniedPath(p)).toBe(true),
  );
  it.each(['env.ts', 'src/environment.ts', '.envrc', 'src/a.ts'])('allows %s', (p) => expect(isDeniedPath(p)).toBe(false));
});

describe('SourceBoundary', () => {
  it('normalize maps spelling variants to one key', async () => {
    const { boundary } = await setup();
    for (const input of ['src/a.ts', './src/a.ts', 'src//a.ts', 'src/../src/a.ts']) {
      expect(boundary.normalize(input)).toBe('src/a.ts');
    }
    for (const input of ['../x', '/abs/src/a.ts', '.env', 'src/missing.ts', '', '.']) {
      expect(boundary.normalize(input)).toBeNull();
    }
  });

  it('verify returns ok for an approved file', async () => {
    const { boundary } = await setup();
    expect(await boundary.verify('src/a.ts')).toBe('ok');
    expect(await boundary.verify('docs/日本.md')).toBe('ok');
  });

  it('verify returns not_found for untracked and denied paths without a mismatch', async () => {
    const { root, boundary, mismatches } = await setup();
    await writeFile(path.join(root, 'untracked.ts'), 'x');
    expect(await boundary.verify('untracked.ts')).toBe('not_found');
    expect(await boundary.verify('.env')).toBe('not_found');
    expect(mismatches()).toBe(0);
  });

  it('verify returns mismatch for an approved file that is missing', async () => {
    const { root, boundary, mismatches } = await setup();
    await rm(path.join(root, 'src/b.ts'));
    expect(await boundary.verify('src/b.ts')).toBe('mismatch');
    expect(mismatches()).toBe(1);
  });

  it('verify returns mismatch for an approved file replaced by a symlink or a directory', async () => {
    const { root, boundary } = await setup();
    await rename(path.join(root, 'src/b.ts'), path.join(root, 'b-moved.ts'));
    await symlink(path.join(root, 'b-moved.ts'), path.join(root, 'src/b.ts'));
    expect(await boundary.verify('src/b.ts')).toBe('mismatch');

    const second = await setup();
    await rm(path.join(second.root, 'src/b.ts'));
    await mkdir(path.join(second.root, 'src/b.ts'));
    expect(await second.boundary.verify('src/b.ts')).toBe('mismatch');
  });

  it('verify returns mismatch for a file reached through a symlinked directory', async () => {
    const { root, boundary } = await setup();
    await rename(path.join(root, 'docs'), path.join(root, 'docs-real'));
    await symlink(path.join(root, 'docs-real'), path.join(root, 'docs'));
    expect(await boundary.verify('docs/日本.md')).toBe('mismatch');
  });

  it('verify returns mismatch when bytes differ even if git status is fooled', async () => {
    const { root, boundary, mismatches } = await setup();
    const file = path.join(root, 'src/a.ts');
    const before = await stat(file);
    await writeFile(file, 'export const a = 9;\nexport const b = 2;\n');
    await utimes(file, before.atime, before.mtime);
    expect(await boundary.verify('src/a.ts')).toBe('mismatch');
    expect(mismatches()).toBe(1);
  });

  it('verifyAll returns ok for a clean clone and mismatch when an approved file is missing', async () => {
    const clean = await setup();
    expect(await clean.boundary.verifyAll()).toBe('ok');
    const broken = await setup();
    await rm(path.join(broken.root, 'src/a.ts'));
    expect(await broken.boundary.verifyAll()).toBe('mismatch');
  });

  it('verifiedLines returns lines of a verified file and null otherwise', async () => {
    const { boundary } = await setup();
    expect(await boundary.verifiedLines('docs/日本.md')).toEqual(['一行目', '二行目', '']);
    expect(await boundary.verifiedLines('.env')).toBeNull();
    expect(boundary.approvedPaths.has('.env')).toBe(false);
    expect(boundary.approvedPaths.has('src/a.ts')).toBe(true);
  });

  it('approved bytes come from the Git object store, never from hashing worktree bytes', async () => {
    const { root, head } = await createRepo(FILES);
    cleanup.push(root);
    const tree = new Map(await loadApprovedTree(root, head));
    await writeFile(path.join(root, 'src/b.ts'), 'forged content not in the object store\n');
    // `hash-object` without -w computes the blob id but never stores the object.
    tree.set('src/b.ts', git(root, 'hash-object', 'src/b.ts'));
    let count = 0;
    const boundary = await createSourceBoundary({ root, approvedTree: tree, onMismatch: () => { count += 1; } });
    expect(await boundary.verify('src/b.ts')).toBe('mismatch');
    expect(count).toBe(1);
    expect(await boundary.verify('src/a.ts')).toBe('ok');
  });

  it('re-verifies a cached file whose metadata changed, even when its mtime is restored', async () => {
    const { root, boundary, mismatches } = await setup();
    expect(await boundary.verify('src/a.ts')).toBe('ok');
    const file = path.join(root, 'src/a.ts');
    const before = await stat(file);
    await writeFile(file, 'export const a = 7;\nexport const b = 2;\n');
    await utimes(file, before.atime, before.mtime);
    expect(await boundary.verifiedBytes('src/a.ts')).toBeNull();
    expect(mismatches()).toBe(1);
  });

  it('serves an unchanged cached file again without a mismatch', async () => {
    const { boundary, mismatches } = await setup();
    const first = await boundary.verifiedBytes('src/a.ts');
    expect(first).not.toBeNull();
    expect(await boundary.verifiedBytes('src/a.ts')).toEqual(first);
    expect(mismatches()).toBe(0);
  });
});
