import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveRepositoryScope } from '../../../../src/storage/shared-embedding/repository-scope.js';
import { createDisposableWorktreeSet } from '../../../benchmarks/performance/git-fixture.js';

let root: string;
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

async function primary(): Promise<string> {
  root = await realpath(await mkdtemp(join(tmpdir(), 'nexus-scope-')));
  const repo = join(root, 'repo');
  await mkdir(join(repo, '.git', 'objects'), { recursive: true });
  await writeFile(join(repo, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  return repo;
}

async function linked(repo: string, backReference?: string): Promise<string> {
  const worktree = join(root, 'wt');
  const admin = join(repo, '.git', 'worktrees', 'wt');
  await mkdir(admin, { recursive: true });
  await mkdir(worktree);
  await writeFile(join(admin, 'HEAD'), '0123\n');
  await writeFile(join(admin, 'commondir'), '../..\n');
  await writeFile(join(admin, 'gitdir'), `${backReference ?? join(worktree, '.git')}\n`);
  await writeFile(join(worktree, '.git'), `gitdir: ${admin}\n`);
  return worktree;
}

function hasAncestorGit(start: string): boolean {
  for (let current = start; ; current = dirname(current)) {
    if (existsSync(join(current, '.git'))) return true;
    if (dirname(current) === current) return false;
  }
}
/** A writable temp base with no `.git` above it (some hosts keep a stray `/tmp/.git`). */
const gitFreeBase = [tmpdir(), '/dev/shm'].find((base) => existsSync(base) && !hasAncestorGit(base));

const idFor = (commonDir: string) =>
  createHash('sha256').update(`nexus-shared-embedding-scope-v1\0${commonDir}`).digest('hex');

describe('resolveRepositoryScope', () => {
  it('resolves a primary repository', async () => {
    const repo = await primary();
    await expect(resolveRepositoryScope(repo)).resolves.toEqual({
      status: 'available', commonDir: join(repo, '.git'), repositoryId: idFor(join(repo, '.git')) });
  });

  it('resolves a linked worktree to the same scope', async () => {
    const repo = await primary();
    const worktree = await linked(repo);
    const scope = await resolveRepositoryScope(worktree);
    expect(scope).toEqual({ status: 'available', commonDir: join(repo, '.git'), repositoryId: idFor(join(repo, '.git')) });
  });

  it('resolves a linked worktree whose back-reference is relative to the admin dir (git --relative-paths)', async () => {
    const repo = await primary();
    const worktree = await linked(repo, '../../../../wt/.git');
    await writeFile(join(worktree, '.git'), 'gitdir: ../repo/.git/worktrees/wt\n');
    const scope = await resolveRepositoryScope(worktree);
    expect(scope).toEqual({ status: 'available', commonDir: join(repo, '.git'), repositoryId: idFor(join(repo, '.git')) });
  });

  it('resolves scope from a nested project root', async () => {
    const repo = await primary();
    await mkdir(join(repo, 'packages', 'a'), { recursive: true });
    await expect(resolveRepositoryScope(join(repo, 'packages', 'a'))).resolves.toMatchObject({
      status: 'available', commonDir: join(repo, '.git') });
  });

  it.skipIf(gitFreeBase === undefined)('returns not_git outside any repository', async () => {
    root = await realpath(await mkdtemp(join(gitFreeBase ?? tmpdir(), 'nexus-scope-')));
    await expect(resolveRepositoryScope(root)).resolves.toEqual({ status: 'unavailable', reason: 'not_git' });
  });

  it('returns malformed_git_file for a .git file without gitdir', async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'nexus-scope-')));
    await writeFile(join(root, '.git'), 'nonsense\n');
    await expect(resolveRepositoryScope(root)).resolves.toEqual({ status: 'unavailable', reason: 'malformed_git_file' });
  });

  it('returns missing_common_dir when the gitdir target is absent', async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'nexus-scope-')));
    await writeFile(join(root, '.git'), `gitdir: ${join(root, 'nowhere')}\n`);
    await expect(resolveRepositoryScope(root)).resolves.toEqual({ status: 'unavailable', reason: 'missing_common_dir' });
  });

  it('rejects a common dir without HEAD and objects (F-001)', async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'nexus-scope-')));
    await mkdir(join(root, '.git'));
    await expect(resolveRepositoryScope(root)).resolves.toEqual({ status: 'unavailable', reason: 'unverified_scope' });
  });

  it('rejects a linked worktree whose back-reference points elsewhere (F-001)', async () => {
    const repo = await primary();
    const worktree = await linked(repo, join(root, 'other', '.git'));
    await expect(resolveRepositoryScope(worktree)).resolves.toEqual({ status: 'unavailable', reason: 'unverified_scope' });
  });

  it('rejects a symlinked .git directory (F-001)', async () => {
    const repo = await primary();
    const alias = join(root, 'alias');
    await mkdir(alias);
    await symlink(join(repo, '.git'), join(alias, '.git'));
    await expect(resolveRepositoryScope(alias)).resolves.toEqual({ status: 'unavailable', reason: 'unverified_scope' });
  });

  it('agrees for real git primary and linked worktrees', async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'nexus-scope-')));
    const set = await createDisposableWorktreeSet('smoke', AbortSignal.timeout(60_000));
    if (set.status === 'skipped') return;
    try {
      const scopes = await Promise.all([set.primary, set.linkedA, set.linkedB].map(resolveRepositoryScope));
      expect(scopes.every((scope) => scope.status === 'available')).toBe(true);
      expect(new Set(scopes.map((scope) => scope.status === 'available' ? scope.repositoryId : '')).size).toBe(1);
    } finally { await set.dispose(); }
  }, 60_000);
});
