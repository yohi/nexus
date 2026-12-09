// Nexus #300 investigation (M3): seed an explicit key set (source effective cache ∩ target-required keys).
// Reuses the existing transfer/verify primitives and keeps their invariants: sorted batches of at most 512 keys,
// read-back digest verification per batch, empty owned target, and exact final membership of the seeded set.
import type { CacheSeedEndpoint } from '../cache-seed-target.js';
import { ownsCacheSeedTarget } from '../cache-seed-target.js';
import { CacheSeedError, inspectCacheKeys, transferCacheBatch, verifyCacheBatch } from '../cache-transfer.js';

export const seedBatchLimit = 512;

export interface KeySetSeedResult {
  readonly seededKeys: number;
  readonly batches: number;
  readonly maxBatchSize: number;
  /** Wall time of transfer + read-back verification. Not a proxy for a future shared-store read path. */
  readonly durationMs: number;
}

export function sortedKeys(keys: Iterable<string>): string[] {
  return [...keys].sort((left, right) => left < right ? -1 : left > right ? 1 : 0);
}

/** Keys the source cache actually holds (read-only connection). */
export function effectiveCacheKeys(endpoint: CacheSeedEndpoint, signal: AbortSignal): Set<string> {
  const keys = new Set<string>();
  inspectCacheKeys(endpoint, signal, (key) => { keys.add(key); });
  return keys;
}

export async function seedKeySet(source: CacheSeedEndpoint, target: CacheSeedEndpoint, keySet: ReadonlySet<string>,
  signal: AbortSignal): Promise<KeySetSeedResult> {
  const started = performance.now();
  if (!ownsCacheSeedTarget(target)) throw new CacheSeedError('target_not_owned');
  if (source.databasePath === target.databasePath) throw new CacheSeedError('cache_identity_mismatch');
  inspectCacheKeys(target, signal, () => { throw new CacheSeedError('target_not_empty'); });
  const keys = sortedKeys(keySet);
  let batches = 0; let maxBatchSize = 0;
  for (let offset = 0; offset < keys.length; offset += seedBatchLimit) {
    signal.throwIfAborted();
    const batch = { keys: keys.slice(offset, offset + seedBatchLimit), signal };
    const digests = await transferCacheBatch(source, target, batch);
    try { await verifyCacheBatch(target, batch, digests); }
    finally { digests.clear(); }
    batches += 1; maxBatchSize = Math.max(maxBatchSize, batch.keys.length);
  }
  let actual = 0;
  inspectCacheKeys(target, signal, (key) => {
    if (!keySet.has(key)) throw new CacheSeedError('target_cache_membership');
    actual += 1;
  });
  if (actual !== keySet.size) throw new CacheSeedError('target_cache_membership');
  return { seededKeys: actual, batches, maxBatchSize, durationMs: performance.now() - started };
}
