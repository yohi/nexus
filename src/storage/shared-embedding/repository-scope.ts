// Nexus #300: repository scope for the shared embedding cache.
// Filesystem-only Git discovery (no `git` subprocess). A scope is established only when the common dir is a real,
// uid-owned Git directory and, for linked worktrees, Git's two-way link is intact (design §5.1, §14 F-001).
import { createHash } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';

export type RepositoryScopeUnavailableReason =
  | 'not_git' | 'malformed_git_file' | 'missing_common_dir' | 'unverified_scope' | 'resolution_failed';

export type RepositoryScope =
  | { status: 'available'; commonDir: string; repositoryId: string }
  | { status: 'unavailable'; reason: RepositoryScopeUnavailableReason };

class ScopeError extends Error {
  constructor(readonly reason: RepositoryScopeUnavailableReason) { super(reason); }
}

const isMissing = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR');

async function lstatOrUndefined(path: string) {
  try { return await lstat(path); }
  catch (error) { if (isMissing(error)) return undefined; throw error; }
}

async function findDotGit(start: string): Promise<string> {
  let current = start;
  for (;;) {
    const candidate = join(current, '.git');
    if (await lstatOrUndefined(candidate) !== undefined) return candidate;
    const parent = dirname(current);
    if (parent === current) throw new ScopeError('not_git');
    current = parent;
  }
}

async function readGitFile(dotGit: string): Promise<string> {
  const lines = (await readFile(dotGit, 'utf8')).split(/\r?\n/).filter((line) => line.trim() !== '');
  const match = lines.length === 1 ? /^gitdir: (.+)$/.exec(lines[0] ?? '') : null;
  if (match?.[1] === undefined) throw new ScopeError('malformed_git_file');
  return resolve(dirname(dotGit), match[1].trim());
}

async function canonicalDirectory(path: string): Promise<string> {
  let canonical: string;
  try { canonical = await realpath(path); }
  catch (error) { if (isMissing(error)) throw new ScopeError('missing_common_dir'); throw error; }
  if (!(await lstat(canonical)).isDirectory()) throw new ScopeError('missing_common_dir');
  return canonical;
}

async function verifyCommonDir(commonDir: string): Promise<void> {
  const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
  const directory = await lstat(commonDir);
  const head = await lstatOrUndefined(join(commonDir, 'HEAD'));
  const objects = await lstatOrUndefined(join(commonDir, 'objects'));
  if (uid === undefined || directory.uid !== uid || head?.isFile() !== true || objects?.isDirectory() !== true) {
    throw new ScopeError('unverified_scope');
  }
}

export async function resolveRepositoryScope(projectRoot: string): Promise<RepositoryScope> {
  try {
    const dotGit = await findDotGit(await realpath(projectRoot));
    const entry = await lstat(dotGit);
    if (entry.isSymbolicLink()) throw new ScopeError('unverified_scope');
    let gitDir: string;
    let linkedWorktree = false;
    if (entry.isDirectory()) gitDir = dotGit;
    else if (entry.isFile()) { gitDir = await canonicalDirectory(await readGitFile(dotGit)); linkedWorktree = true; }
    else throw new ScopeError('unverified_scope');

    const commondirFile = join(gitDir, 'commondir');
    const commonDir = await lstatOrUndefined(commondirFile) === undefined
      ? await canonicalDirectory(gitDir)
      : await canonicalDirectory(resolve(gitDir, (await readFile(commondirFile, 'utf8')).trim()));
    await verifyCommonDir(commonDir);

    if (linkedWorktree) {
      // Git keeps a linked worktree's admin dir at <common>/worktrees/<name> with a `gitdir` back-reference to the
      // worktree's `.git` file. Gitfiles without that two-way link (submodules, --separate-git-dir) are not scoped.
      if (!gitDir.startsWith(`${join(commonDir, 'worktrees')}${sep}`)) throw new ScopeError('unverified_scope');
      let backReference: string;
      // Git writes it absolute, or relative to the admin dir (`worktree.useRelativePaths`); never relative to cwd.
      try { backReference = await realpath(resolve(gitDir, (await readFile(join(gitDir, 'gitdir'), 'utf8')).trim())); }
      catch (error) { if (isMissing(error)) throw new ScopeError('unverified_scope'); throw error; }
      if (backReference !== await realpath(dotGit)) throw new ScopeError('unverified_scope');
    }
    const repositoryId = createHash('sha256').update(`nexus-shared-embedding-scope-v1\0${commonDir}`).digest('hex');
    return { status: 'available', commonDir, repositoryId };
  } catch (error) {
    return { status: 'unavailable', reason: error instanceof ScopeError ? error.reason : 'resolution_failed' };
  }
}
