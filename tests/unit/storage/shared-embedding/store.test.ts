import { chmod, link, lstat, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeVector } from '../../../../src/storage/shared-embedding/codec.js';
import { SharedEmbeddingStore, SharedStoreError } from '../../../../src/storage/shared-embedding/store.js';

let dir: string;
let path: string;
const stores: SharedEmbeddingStore[] = [];
const DAY = 86_400_000;

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'nexus-shared-store-')));
  await chmod(dir, 0o700);
  path = join(dir, 'cache.db');
});
afterEach(async () => {
  vi.restoreAllMocks();
  for (const store of stores.splice(0)) store.close();
  await rm(dir, { recursive: true, force: true });
});

const open = (now: () => number = () => 1_000 * DAY) => {
  const store = SharedEmbeddingStore.open(path, { now });
  stores.push(store);
  return store;
};
const vec = (seed: number, dims = 4) => Array.from({ length: dims }, (_, i) => Math.fround((seed + 1) * (i + 1) / 7));
const entries = (count: number, offset = 0, dims = 4) =>
  Array.from({ length: count }, (_, i) => ({ hash: `embedding:v1:fp:${String(i + offset).padStart(6, '0')}`, vector: vec(i + offset, dims) }));
const raw = () => { const db = new Database(path); return db; };
const expectCode = (fn: () => unknown, code: SharedStoreError['code']) => {
  try { fn(); } catch (error) { expect(error).toBeInstanceOf(SharedStoreError); expect((error as SharedStoreError).code).toBe(code); return; }
  throw new Error(`expected SharedStoreError ${code}`);
};

describe('SharedEmbeddingStore schema and file safety', () => {
  it('creates schema with user_version 1, WAL, auto_vacuum INCREMENTAL and mode 0600', async () => {
    open();
    const db = raw();
    expect(db.pragma('user_version', { simple: true })).toBe(1);
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('auto_vacuum', { simple: true })).toBe(2);
    expect(db.prepare("SELECT value FROM meta WHERE key = 'encoding'").pluck().get()).toBe('f32le');
    db.close();
    expect((await lstat(path)).mode & 0o777).toBe(0o600);
  });

  it('reopens an existing store', () => {
    open().publish(entries(2));
    stores.pop()?.close();
    expect(open().lookup(entries(2).map((entry) => entry.hash), 4).vectors.size).toBe(2);
  });

  it('refuses a foreign SQLite database without modifying it (F-001)', async () => {
    const db = new Database(path); db.exec('CREATE TABLE other (x)'); db.close();
    await chmod(path, 0o600);
    const before = await readFile(path);
    expectCode(() => open(), 'schema_mismatch');
    expect((await readFile(path)).equals(before)).toBe(true);
  });

  it('does not mistake a concurrent first-time initialization for a schema mismatch', async () => {
    // State right after the creator switched the new file to WAL, before its schema transaction committed.
    const pre = new Database(path); pre.pragma('journal_mode = WAL'); pre.close();
    await chmod(path, 0o600);
    type Pragma = (this: Database.Database, source: string, options?: Database.PragmaOptions) => unknown;
    const original = Reflect.get(Database.prototype, 'pragma') as Pragma;
    let raced = false;
    vi.spyOn(Database.prototype, 'pragma').mockImplementation(function (this: Database.Database, source: string, options?: Database.PragmaOptions) {
      const result = original.call(this, source, options);
      if (!raced && this.readonly && source === 'user_version') {
        raced = true;
        // The creator commits its schema between the reader's two statements.
        const creator = new Database(path);
        creator.transaction(() => {
          creator.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
            CREATE TABLE vectors (cache_key TEXT PRIMARY KEY, dimensions INTEGER NOT NULL, encoding TEXT NOT NULL,
              vector BLOB NOT NULL, digest BLOB NOT NULL, created_at INTEGER NOT NULL, last_used_day INTEGER NOT NULL) STRICT;
            INSERT INTO meta VALUES ('schema', 'nexus-shared-embedding-v1'), ('encoding', 'f32le');`);
          original.call(creator, 'user_version = 1');
        }).immediate();
        creator.close();
      }
      return result;
    });
    const store = open();
    expect(raced).toBe(true);
    expect(store.publish(entries(1))).toMatchObject({ inserted: 1 });
  });

  it('throws schema_mismatch for an unknown user_version', () => {
    open(); stores.pop()?.close();
    const db = raw(); db.pragma('user_version = 7'); db.close();
    expectCode(() => open(), 'schema_mismatch');
  });

  it('throws corrupt for a non-SQLite file', async () => {
    await writeFile(path, 'not sqlite at all, definitely not a database header'.repeat(100), { mode: 0o600 });
    expectCode(() => open(), 'corrupt');
  });

  it('rejects symlinked, hardlinked, foreign-mode database files (F-001)', async () => {
    open(); stores.pop()?.close();
    await chmod(path, 0o644);
    expectCode(() => open(), 'insecure');
    await chmod(path, 0o600);
    await link(path, join(dir, 'hard'));
    expectCode(() => open(), 'insecure');
    await rm(join(dir, 'hard'));
    await rename(path, join(dir, 'real.db'));
    await symlink(join(dir, 'real.db'), path);
    expectCode(() => open(), 'insecure');
  });

  it('rejects a symlinked WAL file (F-001)', async () => {
    open(); stores.pop()?.close();
    await rm(`${path}-wal`, { force: true });
    await writeFile(join(dir, 'elsewhere'), '');
    await symlink(join(dir, 'elsewhere'), `${path}-wal`);
    expectCode(() => open(), 'insecure');
  });

  it('detects replacement of the database while open (F-001)', async () => {
    const store = open();
    await rename(path, join(dir, 'moved.db'));
    await writeFile(path, '', { mode: 0o600 });
    expectCode(() => store.verifyIdentity(), 'replaced');
    expectCode(() => store.publish(entries(1)), 'replaced');
  });

  it('verifies identity before touch and does not update the replaced database (F-002)', async () => {
    const store = open();
    store.publish(entries(1));
    await rename(path, join(dir, 'moved.db'));
    await writeFile(path, '', { mode: 0o600 });
    const update = vi.spyOn(Database.prototype, 'transaction');
    expectCode(() => { store.touch(entries(1).map((entry) => entry.hash)); }, 'replaced');
    expect(update).not.toHaveBeenCalled();
  });
});

describe('SharedEmbeddingStore publication and lookup', () => {
  it('returns decoded vectors and skips absent keys', () => {
    const store = open();
    expect(store.publish(entries(3))).toMatchObject({ inserted: 3, conflicts: 0, skippedBusy: 0, bytesWritten: 48 });
    const result = store.lookup([...entries(3).map((entry) => entry.hash), 'embedding:v1:fp:absent'], 4);
    expect(result.vectors.size).toBe(3);
    expect(result.vectors.get(entries(1)[0]?.hash ?? '')).toEqual(vec(0));
    expect(result).toMatchObject({ rejected: 0, bytesRead: 48 });
  });

  it('is insert-only: a second publish of a key reports a conflict and keeps the first vector (F-004)', () => {
    const store = open();
    const [first] = entries(1);
    if (first === undefined) throw new Error('fixture');
    store.publish([first]);
    expect(store.publish([{ hash: first.hash, vector: vec(99) }])).toMatchObject({ inserted: 0, conflicts: 1 });
    expect(store.lookup([first.hash], 4).vectors.get(first.hash)).toEqual(vec(0));
  });

  it('skips vectors that are not finite after float32 conversion', () => {
    const store = open();
    expect(store.publish([{ hash: 'embedding:v1:fp:x', vector: [1, 2, 3, 3.5e38] }])).toMatchObject({ inserted: 0, invalid: 1 });
  });

  it('rejects rows with tampered digest, dimensions or encoding and counts them', () => {
    const store = open();
    store.publish(entries(3));
    const db = raw();
    const [a, b, c] = entries(3).map((entry) => entry.hash);
    db.prepare('UPDATE vectors SET vector = ? WHERE cache_key = ?').run(encodeVector(vec(50)), a);
    db.prepare('UPDATE vectors SET dimensions = 5 WHERE cache_key = ?').run(b);
    db.close();
    const result = store.lookup([a ?? '', b ?? '', c ?? ''], 4);
    expect([...result.vectors.keys()]).toEqual([c]);
    expect(result.rejected).toBe(2);
    expect(store.lookup([c ?? ''], 8)).toMatchObject({ rejected: 1 });
  });

  it('treats SQLITE_BUSY as a normal publication skip, not an error (F-004)', () => {
    const store = SharedEmbeddingStore.open(path, { now: () => 1_000 * DAY, busyTimeoutMs: 10 });
    stores.push(store);
    const locker = raw();
    locker.exec('BEGIN IMMEDIATE');
    try {
      expect(store.publish(entries(3))).toMatchObject({ inserted: 0, skippedBusy: 3 });
      expect(() => store.touch(entries(3).map((entry) => entry.hash))).not.toThrow();
      expect(store.collectGarbage({ maxBytes: 0, maxUnusedDays: 0 })).toMatchObject({ deleted: 0, skippedBusy: true });
    } finally { locker.exec('ROLLBACK'); locker.close(); }
    expect(store.publish(entries(3))).toMatchObject({ inserted: 3 });
  });

  it('chunks lookups above 500 keys and publications above 256 rows', () => {
    const store = open();
    const many = entries(700);
    expect(store.publish(many).inserted).toBe(700);
    expect(store.lookup(many.map((entry) => entry.hash), 4).vectors.size).toBe(700);
  });

  it('touch updates last_used_day only when older', () => {
    let now = 1_000 * DAY;
    const store = open(() => now);
    store.publish(entries(1));
    now = 1_005 * DAY;
    store.touch(entries(1).map((entry) => entry.hash));
    const db = raw();
    expect(db.prepare('SELECT last_used_day FROM vectors').pluck().get()).toBe(1_005);
    db.close();
  });

  it('reports logical used bytes', () => {
    const store = open();
    const before = store.usedBytes();
    store.publish(entries(200, 0, 256));
    expect(store.usedBytes()).toBeGreaterThan(before + 200 * 1024);
  });
});

describe('SharedEmbeddingStore GC (F-002)', () => {
  it('deletes rows unused for more than maxUnusedDays even under the limit', () => {
    let now = 1_000 * DAY;
    const store = open(() => now);
    store.publish(entries(3));
    now = 1_200 * DAY;
    store.publish(entries(2, 10));
    expect(store.collectGarbage({ maxBytes: 1 << 30, maxUnusedDays: 90 })).toMatchObject({ deleted: 3 });
    expect(store.lookup(entries(3).map((entry) => entry.hash), 4).vectors.size).toBe(0);
    expect(store.lookup(entries(2, 10).map((entry) => entry.hash), 4).vectors.size).toBe(2);
  });

  it('evicts oldest by (last_used_day, created_at) toward 90% of maxBytes, at most 2000 rows per round', () => {
    let now = 1_000 * DAY;
    const store = open(() => now);
    store.publish(entries(1_500, 0, 256));
    now = 1_001 * DAY;
    store.publish(entries(1_500, 1_500, 256));
    const used = store.usedBytes();
    const result = store.collectGarbage({ maxBytes: Math.floor(used * 0.6), maxUnusedDays: 90 });
    expect(result.deleted).toBeGreaterThan(0);
    expect(result.deleted).toBeLessThanOrEqual(2_000);
    const oldest = store.lookup(entries(10).map((entry) => entry.hash), 256).vectors.size;
    const newest = store.lookup(entries(10, 2_990).map((entry) => entry.hash), 256).vectors.size;
    expect(oldest).toBe(0);
    expect(newest).toBe(10);
    expect(store.usedBytes()).toBeLessThan(used);
  });
});
