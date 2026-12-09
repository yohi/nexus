// Nexus #300: repository-scoped, insert-only SQLite store of immutable embedding vectors (design §5.3, §7, §8, §14).
// Synchronous (better-sqlite3); every operation is bounded. SQLITE_BUSY never throws: it is a normal degradation.
import { closeSync, constants as fsConstants, lstatSync, openSync } from 'node:fs';
import Database from 'better-sqlite3';
import type { EmbeddingCacheEntry } from '../interfaces/metadata-store.js';
import { decodeVector, encodeVector, SHARED_ENCODING, vectorDigest } from './codec.js';

export const SHARED_SCHEMA = 'nexus-shared-embedding-v1';
export const SHARED_USER_VERSION = 1;
export const LOOKUP_BATCH = 500;
export const PUBLISH_BATCH = 256;
export const GC_ROW_BUDGET = 2_000;
export const VACUUM_PAGES = 1_024;
const DAY_MS = 86_400_000;

export type SharedStoreErrorCode = 'corrupt' | 'schema_mismatch' | 'cantopen' | 'io' | 'insecure' | 'replaced';

// No TypeScript parameter properties in this module: child-process tests load it with Node type stripping.
export class SharedStoreError extends Error {
  readonly code: SharedStoreErrorCode;
  constructor(code: SharedStoreErrorCode, options?: { cause?: unknown }) {
    super(`shared embedding store ${code}`, options);
    this.name = 'SharedStoreError';
    this.code = code;
  }
}

export interface SharedStoreOptions { readonly busyTimeoutMs?: number; readonly now?: () => number }
export interface LookupResult { readonly vectors: Map<string, number[]>; readonly rejected: number; readonly bytesRead: number; readonly busy: number }
export interface PublishResult {
  readonly inserted: number; readonly conflicts: number; readonly skippedBusy: number; readonly invalid: number; readonly bytesWritten: number;
}
export interface GcResult { readonly deleted: number; readonly skippedBusy: boolean }

const sqliteCode = (error: unknown): string | undefined =>
  error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
const isBusy = (error: unknown): boolean => {
  const code = sqliteCode(error);
  return code !== undefined && (code.startsWith('SQLITE_BUSY') || code.startsWith('SQLITE_LOCKED'));
};

function toStoreError(error: unknown): SharedStoreError {
  if (error instanceof SharedStoreError) return error;
  const code = sqliteCode(error) ?? '';
  if (code.startsWith('SQLITE_CORRUPT') || code === 'SQLITE_NOTADB') return new SharedStoreError('corrupt', { cause: error });
  if (code.startsWith('SQLITE_CANTOPEN')) return new SharedStoreError('cantopen', { cause: error });
  return new SharedStoreError('io', { cause: error });
}

const sleepSync = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

/** Database, WAL and SHM must be regular, uid-owned, private, single-link files when present (F-001). */
function verifyFiles(databasePath: string, uid: number): void {
  for (const suffix of ['', '-wal', '-shm']) {
    let stat;
    try { stat = lstatSync(`${databasePath}${suffix}`); }
    catch (error) {
      if (suffix !== '' && error instanceof Error && 'code' in error && error.code === 'ENOENT') continue;
      throw new SharedStoreError('cantopen', { cause: error });
    }
    if (!stat.isFile() || stat.uid !== uid || (stat.mode & 0o077) !== 0 || stat.nlink !== 1) throw new SharedStoreError('insecure');
  }
}

type SchemaState = 'valid' | 'uninitialized';

/** Read-only inspection of an existing file; never modifies a foreign database (F-001). */
function inspectSchema(databasePath: string): SchemaState {
  let db: Database.Database | undefined;
  try {
    db = new Database(databasePath, { readonly: true, fileMustExist: true });
    const reader = db;
    // One read transaction: both reads see the same snapshot, so a concurrent first-time initialization committing
    // between them is reported as `uninitialized` (retried) rather than as a schema mismatch.
    const { version, objects } = reader.transaction(() => ({
      version: reader.pragma('user_version', { simple: true }) as number,
      objects: reader.prepare('SELECT COUNT(*) FROM sqlite_master').pluck().get() as number,
    }))();
    if (version === 0) {
      if (objects === 0) return 'uninitialized';
      throw new SharedStoreError('schema_mismatch');
    }
    if (version !== SHARED_USER_VERSION) throw new SharedStoreError('schema_mismatch');
    const meta = new Map((db.prepare('SELECT key, value FROM meta').all() as Array<{ key: string; value: string }>)
      .map((row) => [row.key, row.value]));
    const hasVectors = db.prepare("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'vectors'").pluck().get() === 1;
    if (meta.get('schema') !== SHARED_SCHEMA || meta.get('encoding') !== SHARED_ENCODING || !hasVectors) {
      throw new SharedStoreError('schema_mismatch');
    }
    return 'valid';
  } catch (error) {
    if (error instanceof SharedStoreError) throw error;
    if ((sqliteCode(error) ?? '').startsWith('SQLITE_ERROR')) throw new SharedStoreError('schema_mismatch', { cause: error });
    throw toStoreError(error);
  } finally { db?.close(); }
}

function initialize(db: Database.Database): void {
  db.pragma('auto_vacuum = INCREMENTAL');
  db.pragma('journal_mode = WAL');
  db.transaction(() => {
    db.exec(`
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
      CREATE TABLE vectors (
        cache_key TEXT PRIMARY KEY,
        dimensions INTEGER NOT NULL CHECK (dimensions > 0),
        encoding TEXT NOT NULL CHECK (encoding = 'f32le'),
        vector BLOB NOT NULL,
        digest BLOB NOT NULL,
        created_at INTEGER NOT NULL,
        last_used_day INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX vectors_lru ON vectors (last_used_day, created_at);
    `);
    const insert = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
    insert.run('schema', SHARED_SCHEMA);
    insert.run('encoding', SHARED_ENCODING);
    db.pragma(`user_version = ${SHARED_USER_VERSION}`);
  }).immediate();
}

export class SharedEmbeddingStore {
  private readonly db: Database.Database;
  private readonly databasePath: string;
  private readonly identity: Readonly<{ dev: bigint; ino: bigint }>;
  private readonly now: () => number;

  private constructor(db: Database.Database, databasePath: string, identity: Readonly<{ dev: bigint; ino: bigint }>, now: () => number) {
    this.db = db;
    this.databasePath = databasePath;
    this.identity = identity;
    this.now = now;
  }

  static open(databasePath: string, options: SharedStoreOptions = {}): SharedEmbeddingStore {
    if (typeof process.getuid !== 'function') throw new SharedStoreError('insecure');
    const uid = process.getuid();
    let created = false;
    try {
      closeSync(openSync(databasePath, fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY | fsConstants.O_NOFOLLOW, 0o600));
      created = true;
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && (error.code === 'EEXIST' || error.code === 'ELOOP'))) throw toStoreError(error);
    }
    verifyFiles(databasePath, uid);
    if (!created) {
      // Another process may have just created the file and be initializing it; wait briefly, never write.
      let state = inspectSchema(databasePath);
      for (let attempt = 0; state === 'uninitialized' && attempt < 40; attempt += 1) { sleepSync(50); state = inspectSchema(databasePath); }
      if (state !== 'valid') throw new SharedStoreError('schema_mismatch');
    }
    const before = lstatSync(databasePath, { bigint: true });
    let db: Database.Database | undefined;
    try {
      db = new Database(databasePath, { fileMustExist: true });
      db.pragma(`busy_timeout = ${options.busyTimeoutMs ?? 250}`);
      if (created) initialize(db);
      verifyFiles(databasePath, uid);
      const after = lstatSync(databasePath, { bigint: true });
      if (after.dev !== before.dev || after.ino !== before.ino) throw new SharedStoreError('replaced');
      return new SharedEmbeddingStore(db, databasePath, { dev: after.dev, ino: after.ino }, options.now ?? Date.now);
    } catch (error) {
      db?.close();
      throw toStoreError(error);
    }
  }

  /** Throws `replaced` when the database path no longer refers to the opened file (F-001). */
  verifyIdentity(): void {
    let stat;
    try { stat = lstatSync(this.databasePath, { bigint: true }); }
    catch (error) { throw new SharedStoreError('replaced', { cause: error }); }
    if (!stat.isFile() || stat.dev !== this.identity.dev || stat.ino !== this.identity.ino) throw new SharedStoreError('replaced');
  }

  private today(): number { return Math.floor(this.now() / DAY_MS); }

  lookup(keys: readonly string[], dimensions: number): LookupResult {
    const vectors = new Map<string, number[]>();
    let rejected = 0; let bytesRead = 0; let busy = 0;
    const unique = [...new Set(keys)];
    for (let offset = 0; offset < unique.length; offset += LOOKUP_BATCH) {
      const batch = unique.slice(offset, offset + LOOKUP_BATCH);
      let rows: Array<{ cache_key: string; dimensions: number; encoding: string; vector: Buffer; digest: Buffer }>;
      try {
        rows = this.db.prepare(`SELECT cache_key, dimensions, encoding, vector, digest FROM vectors WHERE cache_key IN (${batch.map(() => '?').join(', ')})`)
          .all(...batch) as typeof rows;
      } catch (error) {
        if (isBusy(error)) { busy += batch.length; continue; }
        throw toStoreError(error);
      }
      for (const row of rows) {
        const vector = row.encoding === SHARED_ENCODING && row.dimensions === dimensions &&
          vectorDigest(row.cache_key, row.dimensions, row.vector).equals(row.digest)
          ? decodeVector(row.vector, dimensions) : undefined;
        if (vector === undefined) { rejected += 1; continue; }
        vectors.set(row.cache_key, vector);
        bytesRead += row.vector.length;
      }
    }
    return { vectors, rejected, bytesRead, busy };
  }

  publish(entries: readonly EmbeddingCacheEntry[]): PublishResult {
    this.verifyIdentity();
    let inserted = 0; let conflicts = 0; let skippedBusy = 0; let invalid = 0; let bytesWritten = 0;
    const createdAt = Math.floor(this.now() / 1000);
    const day = this.today();
    const rows: Array<{ key: string; dims: number; blob: Buffer; digest: Buffer }> = [];
    for (const entry of entries) {
      let blob: Buffer;
      try { blob = encodeVector(entry.vector); }
      catch { invalid += 1; continue; }
      if (entry.vector.length === 0) { invalid += 1; continue; }
      rows.push({ key: entry.hash, dims: entry.vector.length, blob, digest: vectorDigest(entry.hash, entry.vector.length, blob) });
    }
    const insert = this.db.prepare(`INSERT INTO vectors (cache_key, dimensions, encoding, vector, digest, created_at, last_used_day)
      VALUES (?, ?, '${SHARED_ENCODING}', ?, ?, ?, ?) ON CONFLICT(cache_key) DO NOTHING`);
    for (let offset = 0; offset < rows.length; offset += PUBLISH_BATCH) {
      const batch = rows.slice(offset, offset + PUBLISH_BATCH);
      try {
        const counts = this.db.transaction(() => {
          let added = 0; let bytes = 0;
          for (const row of batch) {
            if (insert.run(row.key, row.dims, row.blob, row.digest, createdAt, day).changes === 1) { added += 1; bytes += row.blob.length; }
          }
          return { added, bytes };
        }).immediate();
        inserted += counts.added; conflicts += batch.length - counts.added; bytesWritten += counts.bytes;
      } catch (error) {
        if (isBusy(error)) { skippedBusy += rows.length - offset; break; }
        throw toStoreError(error);
      }
    }
    return { inserted, conflicts, skippedBusy, invalid, bytesWritten };
  }

  touch(keys: readonly string[]): void {
    this.verifyIdentity();
    const day = this.today();
    const unique = [...new Set(keys)];
    for (let offset = 0; offset < unique.length; offset += PUBLISH_BATCH) {
      const batch = unique.slice(offset, offset + PUBLISH_BATCH);
      try {
        this.db.transaction(() => {
          this.db.prepare(`UPDATE vectors SET last_used_day = ? WHERE last_used_day < ? AND cache_key IN (${batch.map(() => '?').join(', ')})`)
            .run(day, day, ...batch);
        }).immediate();
      } catch (error) {
        if (isBusy(error)) return;
        throw toStoreError(error);
      }
    }
  }

  /** SQLite logical usage: (page_count − freelist_count) × page_size. Soft-limit basis (F-002). */
  usedBytes(): number {
    try {
      const pageSize = this.db.pragma('page_size', { simple: true }) as number;
      const pageCount = this.db.pragma('page_count', { simple: true }) as number;
      const freelist = this.db.pragma('freelist_count', { simple: true }) as number;
      return (pageCount - freelist) * pageSize;
    } catch (error) { throw toStoreError(error); }
  }

  /** One bounded GC round: expired rows, then oldest rows toward 90% of maxBytes; ≤ GC_ROW_BUDGET rows (F-002). */
  collectGarbage(limits: Readonly<{ maxBytes: number; maxUnusedDays: number }>): GcResult {
    this.verifyIdentity();
    const day = this.today();
    const deleteOldest = this.db.prepare(`DELETE FROM vectors WHERE rowid IN (
      SELECT rowid FROM vectors WHERE last_used_day < ? ORDER BY last_used_day, created_at LIMIT ?)`);
    let deleted: number;
    try {
      deleted = this.db.transaction(() => {
        let removed = Number(deleteOldest.run(day - limits.maxUnusedDays, GC_ROW_BUDGET).changes);
        const used = this.usedBytes();
        if (used > limits.maxBytes && removed < GC_ROW_BUDGET) {
          const rows = this.db.prepare('SELECT COUNT(*) FROM vectors').pluck().get() as number;
          const perRow = rows === 0 ? used : used / rows;
          const wanted = Math.ceil((used - limits.maxBytes * 0.9) / perRow);
          const budget = Math.min(GC_ROW_BUDGET - removed, Math.max(1, wanted));
          removed += Number(deleteOldest.run(Number.MAX_SAFE_INTEGER, budget).changes);
        }
        return removed;
      }).immediate();
    } catch (error) {
      if (isBusy(error)) return { deleted: 0, skippedBusy: true };
      throw toStoreError(error);
    }
    try { this.db.pragma(`incremental_vacuum(${VACUUM_PAGES})`); }
    catch (error) { if (!isBusy(error)) throw toStoreError(error); }
    return { deleted, skippedBusy: false };
  }

  close(): void {
    try { this.db.close(); } catch { /* already closed */ }
  }
}
