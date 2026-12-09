import { describe, expect, it } from 'vitest';

import { executeIndexStatus } from '../../../../src/server/tools/index-status.js';
import type { IIndexPipeline } from '../../../../src/types/index.js';
import { PluginRegistry } from '../../../../src/plugins/registry.js';
import { TypeScriptLanguagePlugin } from '../../../../src/plugins/languages/typescript.js';
import { TestEmbeddingProvider } from '../../../unit/plugins/embeddings/test-embedding-provider.js';
import { InMemoryMetadataStore } from '../../../unit/storage/in-memory-metadata-store.js';
import { InMemoryVectorStore } from '../../../unit/storage/in-memory-vector-store.js';

describe('executeIndexStatus', () => {
  it('aggregates metadata, vector stats, DLQ-backed skipped files, and plugin health', async () => {
    const metadataStore = new InMemoryMetadataStore();
    const vectorStore = new InMemoryVectorStore({ dimensions: 64 });
    const registry = new PluginRegistry();
    registry.registerLanguage(new TypeScriptLanguagePlugin());
    registry.registerEmbeddingProvider('test', new TestEmbeddingProvider());

    await metadataStore.initialize();
    await vectorStore.initialize();
    await metadataStore.setIndexStats({
      id: 'primary',
      totalFiles: 1,
      totalChunks: 2,
      lastIndexedAt: null,
      lastFullScanAt: null,
      overflowCount: 0,
      lastError: null,
    });
    await metadataStore.upsertDeadLetterEntries([
      {
        id: 'dlq-1',
        filePath: 'src/auth.ts',
        contentHash: 'hash-1',
        errorMessage: 'embed failed',
        attempts: 3,
        recoveryAttempts: 0,
        createdAt: '2026-04-07T00:00:00.000Z',
        updatedAt: '2026-04-07T00:00:00.000Z',
        lastRetryAt: null,
      },
    ]);

    const mockPipeline = {
      getProgress: () => ({
        status: 'idle' as const,
        processedFiles: 0,
        totalFiles: 0,
      }),
    };

    const result = await executeIndexStatus(metadataStore, vectorStore, registry, mockPipeline as any);

    expect(result.skippedFiles).toBe(1);
    expect(result.indexStats).toMatchObject({ totalFiles: 1, totalChunks: 2 });
    expect(result.vectorStats).toMatchObject({ totalChunks: 0, totalFiles: 0, dimensions: 64 });
    expect(result.pluginHealth).toMatchObject({
      languages: { registered: ['typescript'], healthy: true },
      embeddings: { provider: 'test', healthy: true },
      healthy: true,
    });
  });

  it('includes structured index status when the metadata store supports it', async () => {
    const metadataStore = new InMemoryMetadataStore();
    const vectorStore = new InMemoryVectorStore({ dimensions: 64 });
    const registry = new PluginRegistry();
    registry.registerLanguage(new TypeScriptLanguagePlugin());
    registry.registerEmbeddingProvider('test', new TestEmbeddingProvider());

    await metadataStore.initialize();
    await vectorStore.initialize();

    const mockPipeline = {
      getProgress: () => ({
        status: 'idle' as const,
        processedFiles: 0,
        totalFiles: 0,
      }),
    };

    const result = await executeIndexStatus(metadataStore, vectorStore, registry, mockPipeline as any);

    expect(result.structuredIndex).toBeDefined();
    expect(result.structuredIndex).toMatchObject({
      schemaVersion: null,
      targetSchemaVersion: 1,
      status: 'reindex_required',
      reindexRequired: true,
    });
  });

  it('exposes the shared embedding cache state and reason only when the runtime supplies them (#300)', async () => {
    const metadataStore = new InMemoryMetadataStore();
    const vectorStore = new InMemoryVectorStore({ dimensions: 64 });
    const registry = new PluginRegistry();
    await metadataStore.initialize();
    await vectorStore.initialize();
    const pipeline = { getProgress: () => ({ status: 'idle' as const, processedFiles: 0, totalFiles: 0 }) } as unknown as IIndexPipeline;
    const without = await executeIndexStatus(metadataStore, vectorStore, registry, pipeline);
    expect(without).not.toHaveProperty('sharedEmbeddingCache');
    const status = await executeIndexStatus(metadataStore, vectorStore, registry, pipeline,
      () => ({ state: 'degraded', reason: 'corrupt' }));
    expect(status.sharedEmbeddingCache).toEqual({ state: 'degraded', reason: 'corrupt' });
  });
});
