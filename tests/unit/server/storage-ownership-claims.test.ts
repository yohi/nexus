import * as fs from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createKernelLockVerifier } from '../../../src/server/storage-ownership/claims.js';

const directories: string[] = [];
const MAX_PROC_LOCK_READS = 16;

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function fixture(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'nexus-storage-lock-'));
  directories.push(directory);
  const path = join(directory, 'lock');
  await writeFile(path, '');
  return path;
}

function matchingPosixWriteLock(path: string): string {
  const stat = fs.lstatSync(path, { bigint: true });
  const major = ((stat.dev >> 8n) & 0xfffn) | ((stat.dev >> 32n) & ~0xfffn);
  const minor = (stat.dev & 0xffn) | ((stat.dev >> 12n) & ~0xfffn);
  const device = `${major.toString(16).padStart(2, '0')}:${minor.toString(16).padStart(2, '0')}`;
  return `1: POSIX ADVISORY WRITE ${process.pid} ${device}:${stat.ino} 0 EOF`;
}

describe('createKernelLockVerifier', () => {
  it('retries transient misses until a matching POSIX WRITE lock appears', async () => {
    const path = await fixture();
    const matchingLine = matchingPosixWriteLock(path);
    let reads = 0;
    const verify = createKernelLockVerifier(() => (++reads <= 3 ? '' : matchingLine));

    expect(verify(path)).toBe(true);
    expect(reads).toBe(4);
  });

  it('returns false after the configured maximum when the lock is always absent', async () => {
    const path = await fixture();
    let reads = 0;

    expect(createKernelLockVerifier(() => { reads += 1; return ''; })(path)).toBe(false);
    expect(reads).toBe(MAX_PROC_LOCK_READS);
  });

  it('returns false without retrying when reading proc locks fails', async () => {
    const path = await fixture();
    let reads = 0;

    expect(createKernelLockVerifier(() => { reads += 1; throw new Error('synthetic reader failure'); })(path)).toBe(false);
    expect(reads).toBe(1);
  });

  it('returns false without reading proc locks when the fixture path is missing', async () => {
    const existingPath = await fixture();
    let reads = 0;

    expect(createKernelLockVerifier(() => { reads += 1; return matchingPosixWriteLock(existingPath); })(join(tmpdir(), 'nexus-storage-lock-missing-fixture'))).toBe(false);
    expect(reads).toBe(0);
  });
});
