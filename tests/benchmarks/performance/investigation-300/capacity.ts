// Nexus #300 investigation (M4): read-only embedding cache capacity.
// Distinguishes the JSON payload stored in `embedding_cache` from the SQLite file footprint.
import { stat } from 'node:fs/promises';
import Database from 'better-sqlite3';

export interface CacheCapacity {
  readonly entries: number;
  /** Σ length(vector) — JSON text bytes (ASCII). */
  readonly vectorPayloadBytes: number;
  /** Σ length(hash) — key text bytes. */
  readonly keyBytes: number;
  readonly payloadBytesPerEntry: number;
  readonly dimensions: number | null;
  /** metadata.db + -wal + -shm apparent bytes (whole store, not only embedding_cache). */
  readonly sqliteFileBytes: number;
  readonly sqlitePageBytes: number;
  readonly sqliteFreelistBytes: number;
}

async function sizeOrZero(path: string): Promise<number> {
  try { return (await stat(path)).size; }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return 0;
    throw error;
  }
}

export async function measureCacheCapacity(databasePath: string): Promise<CacheCapacity> {
  const database = new Database(databasePath, { readonly: true, fileMustExist: true });
  let row: { entries: number; payload: number | null; keys: number | null; dimensions: number | null };
  let pageSize: number; let pageCount: number; let freelist: number;
  try {
    row = database.prepare(`SELECT COUNT(*) AS entries, SUM(length(vector)) AS payload, SUM(length(hash)) AS keys,
      MAX(dimensions) AS dimensions FROM embedding_cache`).get() as typeof row;
    pageSize = database.pragma('page_size', { simple: true }) as number;
    pageCount = database.pragma('page_count', { simple: true }) as number;
    freelist = database.pragma('freelist_count', { simple: true }) as number;
  } finally { database.close(); }
  let fileBytes = 0;
  for (const suffix of ['', '-wal', '-shm']) fileBytes += await sizeOrZero(`${databasePath}${suffix}`);
  const payload = row.payload ?? 0;
  return { entries: row.entries, vectorPayloadBytes: payload, keyBytes: row.keys ?? 0,
    payloadBytesPerEntry: row.entries === 0 ? 0 : payload / row.entries, dimensions: row.dimensions,
    sqliteFileBytes: fileBytes, sqlitePageBytes: pageSize * pageCount, sqliteFreelistBytes: pageSize * freelist };
}

export interface CapacityProjection {
  readonly dimensions: number;
  readonly estimated: boolean;
  readonly payloadBytesPerEntry: number;
  /** N worktrees with independent L2 caches (today). */
  readonly independentPayloadBytes: number;
  /** Shared store only (local L2 removed). */
  readonly sharedOnlyPayloadBytes: number;
  /** Shared store plus retained per-worktree L2 (coexistence). */
  readonly coexistencePayloadBytes: number;
}

/**
 * Linear projection of JSON payload per entry from measured dimensions to `dimensions` (estimate: JSON text grows
 * roughly linearly with component count; real-provider float formatting may differ).
 */
export function projectCapacity(measuredBytesPerEntry: number, measuredDimensions: number, dimensions: number,
  independentKeys: number, sharedUnionKeys: number): CapacityProjection {
  const perEntry = measuredBytesPerEntry * dimensions / measuredDimensions;
  return { dimensions, estimated: dimensions !== measuredDimensions, payloadBytesPerEntry: perEntry,
    independentPayloadBytes: perEntry * independentKeys, sharedOnlyPayloadBytes: perEntry * sharedUnionKeys,
    coexistencePayloadBytes: perEntry * (independentKeys + sharedUnionKeys) };
}
