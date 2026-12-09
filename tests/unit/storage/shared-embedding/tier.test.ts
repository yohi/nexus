import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SharedEmbeddingHooks } from '../../../../src/observability/types.js';
import type { SharedCacheLocation } from '../../../../src/storage/shared-embedding/location.js';
import { SharedEmbeddingStore } from '../../../../src/storage/shared-embedding/store.js';
import { createSharedEmbeddingTier, type SharedEmbeddingTier } from '../../../../src/storage/shared-embedding/tier.js';

const DAY = 86_400_000;
const LIMITS = { maxBytes: 1 << 30, maxUnusedDays: 90 };
let base: string;
let location: SharedCacheLocation & { status: 'ready' };
const tiers: SharedEmbeddingTier[] = [];

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), 'nexus-shared-tier-')));
  const directory = join(base, 'repo-id');
  await mkdir(directory, { mode: 0o700 });
  await chmod(directory, 0o700);
  location = { status: 'ready', directory, databasePath: join(directory, 'cache.db') };
});
afterEach(async () => {
  for (const tier of tiers.splice(0)) tier.close();
  await rm(base, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const vec = (seed: number, dims = 4) => Array.from({ length: dims }, (_, i) => Math.fround((seed + 1) * (i + 1) / 7));
const entries = (count: number, offset = 0) =>
  Array.from({ length: count }, (_, i) => ({ hash: `embedding:v1:fp:${String(i + offset).padStart(6, '0')}`, vector: vec(i + offset) }));
const keys = (count: number, offset = 0) => entries(count, offset).map((entry) => entry.hash);

function makeTier(overrides: Partial<Parameters<typeof createSharedEmbeddingTier>[0]> = {}) {
  const events: Array<{ kind: string; count: number }> = [];
  const states: string[] = [];
  const logs: string[] = [];
  const hooks: SharedEmbeddingHooks = {
    onSharedEmbeddingCache: (event) => { events.push(event); },
    onSharedEmbeddingState: (state) => { states.push(state); },
  };
  const tier = createSharedEmbeddingTier({ location, limits: LIMITS, hooks, log: (line) => { logs.push(line); }, now: () => 1_000 * DAY, ...overrides });
  tiers.push(tier);
  return { tier, events, states, logs };
}
const count = (events: Array<{ kind: string; count: number }>, kind: string) =>
  events.filter((event) => event.kind === kind).reduce((sum, event) => sum + event.count, 0);

describe('createSharedEmbeddingTier', () => {
  it('disabled and inactive tiers return empty lookups and ignore publish', async () => {
    for (const input of ['disabled', { status: 'inactive', reason: 'path_overlap' }] as const) {
      const { tier } = makeTier({ location: input });
      tier.publish(entries(2));
      expect(tier.lookup(keys(2), 4).size).toBe(0);
    }
    expect(tiers[0]?.state()).toEqual({ kind: 'disabled' });
    expect(tiers[1]?.state()).toEqual({ kind: 'inactive', reason: 'path_overlap' });
    await expect(realpath(location.databasePath)).rejects.toThrow();
  });

  it('active tier serves published vectors and touches hits', () => {
    let now = 1_000 * DAY;
    const { tier, events } = makeTier({ now: () => now });
    expect(tier.state()).toEqual({ kind: 'active' });
    tier.publish(entries(3));
    expect(count(events, 'published')).toBe(3);
    expect(count(events, 'bytes_published')).toBe(48);
    now = 1_010 * DAY;
    const hits = tier.lookup([...keys(3), 'embedding:v1:fp:absent'], 4);
    expect(hits.size).toBe(3);
    expect(hits.get(keys(1)[0] ?? '')).toEqual(vec(0));
    expect(count(events, 'bytes_read')).toBe(48);
    const db = new Database(location.databasePath, { readonly: true });
    expect(db.prepare('SELECT DISTINCT last_used_day FROM vectors').pluck().all()).toEqual([1_010]);
    db.close();
  });

  it('counts conflicts with existing keys as publish_conflict (F-004)', () => {
    const { tier, events } = makeTier();
    tier.publish(entries(2));
    tier.publish([{ hash: keys(1)[0] ?? '', vector: vec(42) }, ...entries(1, 5)]);
    expect(count(events, 'publish_conflict')).toBe(1);
    expect(count(events, 'published')).toBe(3);
  });

  it('first SharedStoreError degrades permanently and later calls do no I/O', async () => {
    const { tier, states, logs } = makeTier();
    tier.publish(entries(1));
    await rm(location.databasePath);
    await writeFile(location.databasePath, '', { mode: 0o600 });
    const lookupSpy = vi.spyOn(SharedEmbeddingStore.prototype, 'lookup');
    const publishSpy = vi.spyOn(SharedEmbeddingStore.prototype, 'publish');
    tier.publish(entries(1, 1));
    expect(tier.state()).toEqual({ kind: 'degraded', reason: 'replaced' });
    publishSpy.mockClear();
    expect(tier.lookup(keys(1), 4).size).toBe(0);
    tier.publish(entries(1, 2));
    expect(lookupSpy).not.toHaveBeenCalled();
    expect(publishSpy).not.toHaveBeenCalled();
    expect(states).toEqual(['active', 'degraded']);
    expect(logs).toHaveLength(2);
  });

  it('lookup degrades to replaced when the database is replaced and returns no shared vectors (F-002)', async () => {
    const { tier, states } = makeTier();
    tier.publish(entries(2));
    await rm(location.databasePath);
    await writeFile(location.databasePath, '', { mode: 0o600 });
    const touchSpy = vi.spyOn(SharedEmbeddingStore.prototype, 'touch');
    expect(tier.lookup(keys(2), 4).size).toBe(0);
    expect(tier.state()).toEqual({ kind: 'degraded', reason: 'replaced' });
    expect(touchSpy).toHaveBeenCalledTimes(1);
    const lookupSpy = vi.spyOn(SharedEmbeddingStore.prototype, 'lookup');
    const publishSpy = vi.spyOn(SharedEmbeddingStore.prototype, 'publish');
    expect(tier.lookup(keys(2), 4).size).toBe(0);
    tier.publish(entries(1, 5));
    expect(lookupSpy).not.toHaveBeenCalled();
    expect(publishSpy).not.toHaveBeenCalled();
    expect(states).toEqual(['active', 'degraded']);
  });

  it('survives removal of the store directory', async () => {
    const { tier } = makeTier();
    tier.publish(entries(2));
    await rm(location.directory, { recursive: true, force: true });
    expect(() => tier.lookup(keys(2), 4)).not.toThrow();
    expect(() => { tier.publish(entries(2, 10)); }).not.toThrow();
    expect(tier.state().kind).toBe('degraded');
  });

  it('degrades on open failure without throwing (schema mismatch)', async () => {
    const db = new Database(location.databasePath); db.exec('CREATE TABLE other (x)'); db.close();
    await chmod(location.databasePath, 0o600);
    const { tier } = makeTier();
    expect(tier.state()).toEqual({ kind: 'degraded', reason: 'schema_mismatch' });
    expect(tier.lookup(keys(1), 4).size).toBe(0);
  });

  it('degrades after more than 16 rejected rows in one runtime', () => {
    const { tier, events } = makeTier();
    tier.publish(entries(20));
    expect(tier.lookup(keys(10), 8).size).toBe(0);
    expect(tier.state().kind).toBe('active');
    tier.lookup(keys(10, 10), 8);
    expect(count(events, 'rejected')).toBe(20);
    expect(tier.state()).toEqual({ kind: 'degraded', reason: 'reject_threshold' });
  });

  it('skips publication while logical usage exceeds maxBytes (F-002)', () => {
    const { tier, events } = makeTier({ limits: { maxBytes: 1, maxUnusedDays: 90 } });
    tier.publish(entries(3));
    expect(count(events, 'published')).toBe(0);
    expect(count(events, 'publish_skipped')).toBe(3);
    expect(tier.state().kind).toBe('active');
  });

  it('runs GC at most once per 60 s', () => {
    let now = 1_000 * DAY;
    const gc = vi.spyOn(SharedEmbeddingStore.prototype, 'collectGarbage');
    const { tier } = makeTier({ now: () => now });
    tier.publish(entries(1));
    tier.publish(entries(1, 1));
    expect(gc).toHaveBeenCalledTimes(1);
    now += 59_000;
    tier.publish(entries(1, 2));
    expect(gc).toHaveBeenCalledTimes(1);
    now += 2_000;
    tier.publish(entries(1, 3));
    expect(gc).toHaveBeenCalledTimes(2);
  });

  it('reports gc_deleted and never fails publication when GC deletes expired rows', () => {
    let now = 1_000 * DAY;
    const { tier, events } = makeTier({ now: () => now });
    tier.publish(entries(3));
    now = 1_200 * DAY;
    tier.publish(entries(1, 10));
    expect(count(events, 'gc_deleted')).toBe(3);
  });

  it('logs one line per state transition without paths', () => {
    const { tier, logs } = makeTier();
    tier.close();
    expect(logs).toHaveLength(1);
    for (const line of logs) {
      expect(line).not.toContain(base);
      expect(line).toMatch(/shared embedding cache/);
    }
  });
});
