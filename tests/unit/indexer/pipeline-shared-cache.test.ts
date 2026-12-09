import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Chunker } from '../../../src/indexer/chunker.js';
import { createEmbeddingCacheIdentity } from '../../../src/indexer/embedding-cache-identity.js';
import { IndexPipeline } from '../../../src/indexer/pipeline.js';
import type { RuntimeEvent, RuntimeObserver } from '../../../src/observability/runtime-observer.js';
import { PluginRegistry } from '../../../src/plugins/registry.js';
import type { EmbeddingCacheEntry } from '../../../src/storage/interfaces/metadata-store.js';
import { SqliteMetadataStore } from '../../../src/storage/metadata-store.js';
import type { SharedEmbeddingTier, SharedTierState } from '../../../src/storage/shared-embedding/tier.js';
import type { EmbeddingConfig, EmbeddingProvider } from '../../../src/types/index.js';
import { InMemoryVectorStore } from '../storage/in-memory-vector-store.js';

const config: EmbeddingConfig = {
  provider: 'test', model: 'model-a', dimensions: 2, maxConcurrency: 1, batchSize: 16, retryCount: 0, retryBaseDelayMs: 0,
};
const identity = createEmbeddingCacheIdentity(config);

class RecordingProvider implements EmbeddingProvider {
  readonly dimensions = 2;
  readonly inputs: string[][] = [];
  constructor(private readonly log: string[] = []) {}
  async embed(texts: string[]): Promise<number[][]> {
    this.inputs.push([...texts]);
    this.log.push('provider');
    return Promise.resolve(texts.map((text) => [text.length, 1]));
  }
  async healthCheck(): Promise<boolean> { return Promise.resolve(true); }
}

class FakeTier implements SharedEmbeddingTier {
  readonly vectors = new Map<string, number[]>();
  readonly lookups: string[][] = [];
  readonly published: EmbeddingCacheEntry[][] = [];
  current: SharedTierState = { kind: 'active' };
  constructor(private readonly log: string[] = []) {}
  lookup(keys: readonly string[]): Map<string, number[]> {
    this.lookups.push([...keys]);
    if (this.current.kind !== 'active') return new Map();
    return new Map(keys.flatMap((key) => { const vector = this.vectors.get(key); return vector === undefined ? [] : [[key, vector]]; }));
  }
  publish(entries: readonly EmbeddingCacheEntry[]): void {
    this.log.push('publish');
    if (this.current.kind === 'active') this.published.push([...entries]);
  }
  state(): SharedTierState { return this.current; }
  close(): void {}
}

describe('IndexPipeline shared embedding tier (#300)', () => {
  let directory: string;
  let metadataStore: SqliteMetadataStore;
  const registry = new PluginRegistry();
  const chunker = new Chunker(registry);

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'nexus-pipeline-shared-'));
    metadataStore = new SqliteMetadataStore({ databasePath: join(directory, 'metadata.db') });
    await metadataStore.initialize();
  });
  afterEach(async () => {
    await metadataStore.close();
    await rm(directory, { recursive: true, force: true });
  });

  const keyFor = async (filePath: string, content: string) => {
    const [chunk] = await chunker.chunkFiles([{ filePath, language: 'text', content }]);
    if (chunk === undefined) throw new Error('fixture');
    return identity.keyFor(chunk.hash);
  };

  async function create(options: { tier?: SharedEmbeddingTier; log?: string[]; configured?: EmbeddingConfig; assertWriterLease?: () => void } = {}) {
    const vectorStore = new InMemoryVectorStore({ dimensions: 2 });
    await vectorStore.initialize();
    const provider = new RecordingProvider(options.log);
    const events: RuntimeEvent[] = [];
    const observer: RuntimeObserver = { onEvent: (event) => { events.push(event); } };
    const outcomes: string[] = [];
    const pipeline = new IndexPipeline({
      metadataStore, vectorStore, chunker, pluginRegistry: registry, embeddingProvider: provider,
      embeddingConfig: options.configured ?? config, observer,
      metricsHooks: {
        onEmbeddingCacheLookup: (outcome, count) => { for (let i = 0; i < count; i += 1) outcomes.push(outcome); },
        onChunksIndexed: () => {}, onReindexComplete: () => {}, onDlqSnapshot: () => {}, onRecoverySweepComplete: () => {}, onIndexingProgress: () => {},
      },
      ...(options.tier === undefined ? {} : { sharedEmbeddingCache: options.tier }),
      ...(options.assertWriterLease === undefined ? {} : { assertWriterLease: options.assertWriterLease }),
    });
    return { pipeline, provider, vectorStore, events, outcomes };
  }

  const index = (pipeline: IndexPipeline, files: Record<string, string>) => pipeline.processEvents(
    Object.keys(files).map((filePath) => ({ type: 'added' as const, filePath, contentHash: filePath, detectedAt: '2026-12-09T00:00:00.000Z' })),
    async (filePath) => Promise.resolve(files[filePath] ?? ''),
  );
  const cacheOutcomes = (events: readonly RuntimeEvent[]) =>
    events.flatMap((event) => event.kind === 'cache_lookup' ? [event.outcome] : []);

  it('serves shared hits without calling the provider and writes them through to local L2 (F-003)', async () => {
    const tier = new FakeTier();
    const key = await keyFor('a.txt', 'shared text');
    tier.vectors.set(key, [7, 7]);
    const { pipeline, provider, events, outcomes, vectorStore } = await create({ tier });
    await index(pipeline, { 'a.txt': 'shared text' });
    expect(provider.inputs).toEqual([]);
    expect(cacheOutcomes(events)).toEqual(['shared_hit']);
    expect(outcomes).toEqual(['shared_hit']);
    expect((await metadataStore.getEmbeddings([key])).get(key)).toEqual([7, 7]);
    expect(tier.published).toEqual([]);
    expect((await vectorStore.search([7, 7], 1))[0]?.score).toBeCloseTo(1);
  });

  it('keeps chunk↔vector mapping for mixed shared hits and misses, publishing only fresh vectors after the local write', async () => {
    const log: string[] = [];
    const tier = new FakeTier(log);
    const hitKey = await keyFor('hit.txt', 'hit');
    tier.vectors.set(hitKey, [9, 9]);
    const originalSet = metadataStore.setEmbeddings.bind(metadataStore);
    vi.spyOn(metadataStore, 'setEmbeddings').mockImplementation(async (entries) => { log.push(`l2:${entries.length}`); return originalSet(entries); });
    const { pipeline, provider, events } = await create({ tier, log });
    await index(pipeline, { 'hit.txt': 'hit', 'miss.txt': 'a miss' });
    const missKey = await keyFor('miss.txt', 'a miss');
    expect(provider.inputs).toEqual([['a miss']]);
    expect(cacheOutcomes(events).sort()).toEqual(['miss', 'shared_hit']);
    const stored = await metadataStore.getEmbeddings([hitKey, missKey]);
    expect(stored.get(hitKey)).toEqual([9, 9]);
    expect(stored.get(missKey)).toEqual([6, 1]);
    expect(tier.published).toEqual([[{ hash: missKey, vector: [6, 1] }]]);
    expect(log.indexOf('publish')).toBeGreaterThan(log.lastIndexOf('l2:1'));
  });

  it('bypasses the shared tier during integrity recovery (no lookup, publish or write-through)', async () => {
    const tier = new FakeTier();
    const key = await keyFor('a.txt', 'shared text');
    tier.vectors.set(key, [7, 7]);
    const { pipeline, provider, events } = await create({ tier });
    (pipeline as unknown as { suppressPersistentEmbeddingWrites: boolean }).suppressPersistentEmbeddingWrites = true;
    await index(pipeline, { 'a.txt': 'shared text' });
    expect(tier.lookups).toEqual([]);
    expect(tier.published).toEqual([]);
    expect(provider.inputs).toEqual([['shared text']]);
    expect(cacheOutcomes(events)).toEqual(['miss']);
    expect((await metadataStore.getEmbeddings([key])).size).toBe(0);
  });

  it('bypasses the shared tier when the cache identity is unavailable', async () => {
    const tier = new FakeTier();
    const { pipeline, provider } = await create({ tier, configured: { ...config, dimensions: 3 } });
    await index(pipeline, { 'a.txt': 'text' });
    expect(tier.lookups).toEqual([]);
    expect(tier.published).toEqual([]);
    expect(provider.inputs).toEqual([['text']]);
  });

  it('degraded tier yields identical vectors and provider calls to no tier', async () => {
    const tier = new FakeTier();
    tier.current = { kind: 'degraded', reason: 'corrupt' };
    const withTier = await create({ tier });
    await index(withTier.pipeline, { 'a.txt': 'alpha', 'b.txt': 'beta' });
    await metadataStore.clearEmbeddings();
    const without = await create();
    await index(without.pipeline, { 'a.txt': 'alpha', 'b.txt': 'beta' });
    expect(withTier.provider.inputs).toEqual(without.provider.inputs);
    expect(cacheOutcomes(withTier.events)).toEqual(cacheOutcomes(without.events));
    expect(await withTier.vectorStore.search([5, 1], 2)).toEqual(await without.vectorStore.search([5, 1], 2));
  });

  it('asserts the writer lease before writing shared hits to local L2', async () => {
    const tier = new FakeTier();
    const key = await keyFor('a.txt', 'shared text');
    tier.vectors.set(key, [7, 7]);
    const assertWriterLease = vi.fn(() => { throw new Error('writer lease lost'); });
    const { pipeline } = await create({ tier, assertWriterLease });
    await expect(index(pipeline, { 'a.txt': 'shared text' })).rejects.toThrow('writer lease lost');
    expect((await metadataStore.getEmbeddings([key])).size).toBe(0);
  });

  it('propagates local L2 write failures and does not publish (F-003)', async () => {
    const tier = new FakeTier();
    vi.spyOn(metadataStore, 'setEmbeddings').mockRejectedValue(new Error('disk full'));
    const { pipeline } = await create({ tier });
    await expect(index(pipeline, { 'a.txt': 'fresh' })).rejects.toThrow('disk full');
    expect(tier.published).toEqual([]);
  });

  it('does not keep unpersisted shared vectors in L1 after a failed local L2 write, so a retry still writes through', async () => {
    const tier = new FakeTier();
    const key = await keyFor('a.txt', 'shared text');
    tier.vectors.set(key, [7, 7]);
    const setEmbeddings = vi.spyOn(metadataStore, 'setEmbeddings').mockRejectedValueOnce(new Error('disk full'));
    const { pipeline, provider, vectorStore } = await create({ tier });
    await expect(index(pipeline, { 'a.txt': 'shared text' })).rejects.toThrow('disk full');
    expect((await metadataStore.getEmbeddings([key])).size).toBe(0);
    await index(pipeline, { 'a.txt': 'shared text' });
    expect(setEmbeddings).toHaveBeenCalledTimes(2);
    expect(setEmbeddings).toHaveBeenLastCalledWith([{ hash: key, vector: [7, 7] }]);
    expect((await metadataStore.getEmbeddings([key])).get(key)).toEqual([7, 7]);
    expect(provider.inputs).toEqual([]);
    expect((await vectorStore.search([7, 7], 1))[0]?.score).toBeCloseTo(1);
  });

  it('ignores shared vectors with wrong dimensions or non-finite values', async () => {
    const tier = new FakeTier();
    tier.vectors.set(await keyFor('a.txt', 'one'), [1, 2, 3]);
    tier.vectors.set(await keyFor('b.txt', 'two'), [Number.NaN, 1]);
    const { pipeline, provider, events } = await create({ tier });
    await index(pipeline, { 'a.txt': 'one', 'b.txt': 'two' });
    expect(provider.inputs.flat().sort()).toEqual(['one', 'two']);
    expect(cacheOutcomes(events)).toEqual(['miss', 'miss']);
  });

  it('does not let a throwing tier fail indexing', async () => {
    const tier = new FakeTier();
    vi.spyOn(tier, 'lookup').mockImplementation(() => { throw new Error('boom'); });
    vi.spyOn(tier, 'publish').mockImplementation(() => { throw new Error('boom'); });
    const { pipeline, provider } = await create({ tier });
    await expect(index(pipeline, { 'a.txt': 'text' })).resolves.toBeDefined();
    expect(provider.inputs).toEqual([['text']]);
  });
});
