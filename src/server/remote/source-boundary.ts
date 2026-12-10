import { constants, type BigIntStats } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';

import { loadApprovedBlobs } from './git.js';

export type VerifyOutcome = 'ok' | 'not_found' | 'mismatch';

/** Paths that are never eligible, even when tracked (design §6.3 a). */
export function isDeniedPath(relPath: string): boolean {
  const segments = relPath.split('/');
  if (segments.some((segment) => segment === '.git' || segment === '.nexus')) return true;
  const base = (segments[segments.length - 1] ?? '').toLowerCase();
  return base === '.nexus.json' || base === '.env' || base.startsWith('.env.');
}

export interface SourceBoundary {
  /** Path eligibility: the approved-tree key for a lexically contained, tracked, non-denied path; otherwise null. */
  normalize(input: string): string | null;
  /** Source verification of one path against the approved blob. */
  verify(relPath: string): Promise<VerifyOutcome>;
  /** `ok` only when every eligible approved path verifies. */
  verifyAll(): Promise<VerifyOutcome>;
  verifiedBytes(relPath: string): Promise<Buffer | null>;
  verifiedLines(relPath: string): Promise<readonly string[] | null>;
  readonly approvedPaths: ReadonlySet<string>;
}

interface CachedFile {
  readonly bytes: Buffer;
  readonly stat: BigIntStats;
}

/** Identity and change metadata; any difference forces re-verification of a cached file. */
const sameFile = (a: BigIntStats, b: BigIntStats): boolean =>
  a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs &&
  a.mode === b.mode;

export async function createSourceBoundary(opts: {
  readonly root: string;
  readonly approvedTree: ReadonlyMap<string, string>;
  readonly onMismatch: () => void;
}): Promise<SourceBoundary> {
  const realRoot = await realpath(opts.root);
  const approvedPaths: ReadonlySet<string> = new Set(
    [...opts.approvedTree.keys()].filter((key) => !isDeniedPath(key)),
  );
  // Approved contents come from the Git object store (not from hashing worktree bytes), so verification does not
  // depend on SHA-1 collision resistance. Only eligible paths are loaded.
  const approvedBlobs = await loadApprovedBlobs(
    opts.root,
    [...approvedPaths].map((key) => opts.approvedTree.get(key) ?? ''),
  );
  const verifiedCache = new Map<string, CachedFile>();

  const normalize = (input: string): string | null => {
    if (typeof input !== 'string' || input.length === 0 || input.includes('\0')) return null;
    const resolved = path.resolve(realRoot, input);
    const relative = path.relative(realRoot, resolved);
    if (relative === '' || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      return null;
    }
    const key = relative.split(path.sep).join('/');
    return approvedPaths.has(key) ? key : null;
  };

  const statOf = async (absolute: string): Promise<BigIntStats | null> => {
    try {
      const linkStat = await lstat(absolute, { bigint: true });
      return linkStat.isSymbolicLink() || !linkStat.isFile() ? null : linkStat;
    } catch {
      return null;
    }
  };

  /** Reads the approved file and returns it only if its bytes equal the approved object at the exact location. */
  const readApproved = async (key: string): Promise<CachedFile | null> => {
    const absolute = path.join(realRoot, key);
    const expected = approvedBlobs.get(opts.approvedTree.get(key) ?? '');
    if (expected === undefined) return null;
    try {
      const linkStat = await statOf(absolute);
      if (linkStat === null) return null;
      if ((await realpath(absolute)) !== absolute) return null;
      const handle = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const fdStat = await handle.stat({ bigint: true });
        if (!fdStat.isFile() || fdStat.dev !== linkStat.dev || fdStat.ino !== linkStat.ino) return null;
        const bytes = await handle.readFile();
        const after = await handle.stat({ bigint: true });
        if (!sameFile(fdStat, after) || !bytes.equals(expected)) return null;
        return { bytes, stat: after };
      } finally {
        await handle.close();
      }
    } catch {
      return null;
    }
  };

  const verifiedBytes = async (relPath: string): Promise<Buffer | null> => {
    const key = normalize(relPath);
    if (key === null) return null;
    const cached = verifiedCache.get(key);
    if (cached !== undefined) {
      // Reuse only while identity and change metadata are unchanged; otherwise re-verify (residual risk §11).
      const current = await statOf(path.join(realRoot, key));
      if (current !== null && sameFile(cached.stat, current)) return cached.bytes;
      verifiedCache.delete(key);
    }
    const verified = await readApproved(key);
    if (verified === null) {
      opts.onMismatch();
      return null;
    }
    verifiedCache.set(key, verified);
    return verified.bytes;
  };

  const verify = async (relPath: string): Promise<VerifyOutcome> => {
    if (normalize(relPath) === null) return 'not_found';
    return (await verifiedBytes(relPath)) === null ? 'mismatch' : 'ok';
  };

  return {
    normalize,
    verify,
    verifiedBytes,
    async verifyAll() {
      for (const key of approvedPaths) {
        if ((await verify(key)) !== 'ok') return 'mismatch';
      }
      return 'ok';
    },
    async verifiedLines(relPath) {
      const bytes = await verifiedBytes(relPath);
      return bytes === null ? null : bytes.toString('utf8').split('\n');
    },
    approvedPaths,
  };
}
