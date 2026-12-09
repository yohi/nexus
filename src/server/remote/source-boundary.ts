import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';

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

const blobId = (bytes: Buffer): string =>
  createHash('sha1').update(`blob ${String(bytes.length)}\0`).update(bytes).digest('hex');

export async function createSourceBoundary(opts: {
  readonly root: string;
  readonly approvedTree: ReadonlyMap<string, string>;
  readonly onMismatch: () => void;
}): Promise<SourceBoundary> {
  const realRoot = await realpath(opts.root);
  const approvedPaths: ReadonlySet<string> = new Set(
    [...opts.approvedTree.keys()].filter((key) => !isDeniedPath(key)),
  );
  const verifiedCache = new Map<string, Buffer>();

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

  /** Reads the approved file and returns its bytes only if it is the exact approved blob at the exact location. */
  const readApproved = async (key: string): Promise<Buffer | null> => {
    const absolute = path.join(realRoot, key);
    try {
      const linkStat = await lstat(absolute);
      if (linkStat.isSymbolicLink() || !linkStat.isFile()) return null;
      if ((await realpath(absolute)) !== absolute) return null;
      const handle = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const fdStat = await handle.stat();
        if (!fdStat.isFile() || fdStat.dev !== linkStat.dev || fdStat.ino !== linkStat.ino) return null;
        const bytes = await handle.readFile();
        return blobId(bytes) === opts.approvedTree.get(key) ? bytes : null;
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
    if (cached !== undefined) return cached;
    const bytes = await readApproved(key);
    if (bytes === null) {
      opts.onMismatch();
      return null;
    }
    verifiedCache.set(key, bytes);
    return bytes;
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
