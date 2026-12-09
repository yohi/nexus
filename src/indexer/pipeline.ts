import { readFile, stat as fsStat } from 'node:fs/promises';
import { Mutex, E_ALREADY_LOCKED, tryAcquire } from 'async-mutex';
import pLimit from 'p-limit';

import { DeadLetterQueue } from './dead-letter-queue.js';
import { MerkleTree } from './merkle-tree.js';
import { computeFileHashStreaming, computeStringHash } from './hash.js';
import type { Chunker, ChunkFallbackReason, ParserOutcome } from './chunker.js';
import type { PluginRegistry } from '../plugins/registry.js';
import type { EventQueue } from './event-queue.js';
import type { MetricsHooks } from '../observability/types.js';
import {
  type EmbeddingProvider,
  type IMetadataStore,
  type IVectorStore,
  type CodeChunk,
  type ChunkWithEmbedding,
  type LegacyShadowTable,
  type IndexEvent,
  type RuntimeInitializationResult,
  type ReindexResult,
  type DeadLetterEntry,
  type MerkleNodeRow,
  type IIndexPipeline,
  type PipelineProgress,
  type RetryExhaustedError,
  DimensionMismatchError,
  type EmbeddingCacheEntry,
  type IndexStatsRow,
  type ReindexOptions,
  type IntegrityRecoveryRequest,
  type ReindexOperationResult,
  supportsStructuredCatalog,
} from '../types/index.js';
import type { StructuredSource, StructuredDeclaration, StructuredImport } from '../structured/contracts.js';
import type { FullRebuildFile, StructuredIndexCoordinator } from './structured-index-coordinator.js';
import { decodeUtf8, sha256Hex } from '../structured/hash.js';
import { createEmbeddingCacheIdentity, type EmbeddingCacheIdentity } from './embedding-cache-identity.js';
import { IntegrityPreflightService } from './integrity-preflight-service.js';
import { IntegrityRecoveryAbortedError } from './integrity-preflight-types.js';
import type { EmbeddingConfig } from '../types/index.js';
import type { EmbeddingChunkOrigin, RuntimeObserver } from '../observability/runtime-observer.js';
import type { SharedEmbeddingTier } from '../storage/shared-embedding/tier.js';
import type { EmbeddingCacheOutcome } from '../observability/types.js';
import { embeddingInputIdentity, emitCacheLookup, observeEmbeddingBatch } from '../observability/embedding-observer.js';
import { emitRuntimeEvent } from '../observability/runtime-observer.js';
import { observeReindex, observeRuntimeWork } from '../observability/runtime-work.js';
import { currentRuntimeDiagnosticContext, incrementRuntimeDiagnosticCounter, markRuntimeDiagnosticStateIntegrity, recordRuntimeDiagnosticProgress, runRuntimeDiagnosticStage } from '../observability/diagnostic-stage-trace.js';

type ContentLoader = (filePath: string) => Promise<string>;
type FileBytesLoader = (filePath: string) => Promise<Uint8Array>;

const fallbackCounterIds: Readonly<Record<ChunkFallbackReason, string>> = {
  no_plugin: 'index.legacy_fallback_no_plugin',
  empty_parse: 'index.legacy_fallback_empty_parse',
  parser_error: 'index.legacy_fallback_parser_error',
};
const parserOutcomeCounterIds: Readonly<Record<ParserOutcome, string>> = {
  attempted: 'index.legacy_parser_attempted',
  succeeded: 'index.legacy_parser_succeeded',
  failed: 'index.legacy_parser_failed',
};

interface IndexPipelineOptions {
  observer?: RuntimeObserver;
  metadataStore: IMetadataStore;
  vectorStore: IVectorStore;
  chunker: Chunker;
  embeddingProvider: EmbeddingProvider;
  embeddingConfig?: Readonly<EmbeddingConfig> | undefined;
  pluginRegistry: PluginRegistry;
  structuredIndexCoordinator?: StructuredIndexCoordinator;
  loadFileBytes?: FileBytesLoader;
  eventQueue?: EventQueue;
  maxFileBytes?: number;
  chunkConcurrency?: number;
  embedBatchWindowSize?: number;
  /** Maximum number of chunk embeddings to keep in the in-memory LRU cache. 0 = disabled. Default: 10_000. */
  embeddingCacheSize?: number;
  onProgress?: (msg: string) => void;
  metricsHooks?: Pick<
    MetricsHooks,
    | 'onChunksIndexed'
    | 'onReindexComplete'
    | 'onDlqSnapshot'
    | 'onRecoverySweepComplete'
    | 'onIndexingProgress'
    | 'onEmbeddingCacheLookup'
  >;
  completionLock?: Mutex;
  /** Nexus #300: optional repository-scoped shared tier between local L2 and the provider (opt-in). */
  sharedEmbeddingCache?: SharedEmbeddingTier | undefined;
  assertWriterLease?: (() => void) | undefined;
  isWriterLeaseHeld?: (() => boolean) | undefined;
}

interface ProcessEventsResult {
  chunksIndexed: number;
  structuredParseFailures: readonly string[];
  embeddingFailures: readonly string[];
}

interface IntegrityRecoveryProcessing {
  readonly request: IntegrityRecoveryRequest;
  readonly scannedEvents: readonly IndexEvent[];
  readonly run: (options?: { fullScan?: boolean; reason?: ReindexOptions['reason'] }) => Promise<IndexEvent[]>;
  readonly stagedSourceIdentities: Map<string, string>;
}

interface ProcessEventsOptions {
  readonly trackProgress?: boolean;
  readonly fullRebuild?: boolean;
  readonly integrityRecovery?: IntegrityRecoveryProcessing;
}

interface ProcessEventWindowResult {
  chunksIndexed: number;
  embeddingFailures: readonly string[];
  parseFailures: readonly string[];
  shouldAbortStructuredFullRebuild: boolean;
}

interface StructuredFileWork {
  source: StructuredSource;
  generationId: string;
  contentHash: string;
  fileCompleteness: 'complete' | 'partial';
  declarations: StructuredDeclaration[];
  imports: StructuredImport[];
  parserId: string;
  parserVersion: string;
  chunks: CodeChunk[];
}

type StructuredReadResult =
  | { kind: 'work'; work: StructuredFileWork }
  | { kind: 'retire' }
  | { kind: 'parse-failed' };

/** A Merkle mutation deferred until the full-rebuild commit boundary. */
type DeferredMerkleOp =
  | { kind: 'update'; filePath: string; contentHash: string }
  | { kind: 'remove'; filePath: string }
  | { kind: 'subtree-delete'; filePath: string };

interface FileWork {
  event: IndexEvent;
  sourceHash: string;
  sourceIdentityHash: string;
  chunks: CodeChunk[];
  structured?: StructuredFileWork;
  structuredRetirement: boolean;
  structuredParseFailed: boolean;
  skipped: boolean;
  skipReason?: string;
}

export class IndexPipeline implements IIndexPipeline {
  private readonly merkleTree: MerkleTree;

  private readonly mutex = new Mutex();
  private pendingExternalProcessEvents = 0;

  private readonly skippedFiles = new Map<string, string>();

  private readonly deadLetterQueue: DeadLetterQueue;

  private readonly completionLock: Mutex;
  private readonly integrityPreflight: IntegrityPreflightService;

  private eventQueue: EventQueue | undefined;

  private dlqStopper: (() => Promise<void>) | undefined;

  private isTreeLoaded = false;

  private abortController = new AbortController();
  private idleCompactionTimer: NodeJS.Timeout | undefined;
  private readonly chunkConcurrency: number;
  private readonly embedBatchWindowSize: number;
  /** Compatibility-scoped content key → embedding vector (LRU eviction). */
  private readonly embeddingCache: Map<string, number[]>;
  private readonly embeddingCacheSize: number;
  private readonly embeddingCacheIdentity: EmbeddingCacheIdentity | undefined;
  private suppressPersistentEmbeddingWrites = false;

  private progress: PipelineProgress = {
    totalFiles: 0,
    processedFiles: 0,
    status: 'idle',
  };

  constructor(private readonly options: IndexPipelineOptions) {
    this.merkleTree = new MerkleTree(options.metadataStore);
    this.chunkConcurrency = options.chunkConcurrency ?? 2;
    this.embedBatchWindowSize = Math.max(1, options.embedBatchWindowSize ?? 16);
    this.embeddingCacheSize = options.embeddingCacheSize ?? 10_000;
    this.embeddingCache = new Map<string, number[]>();
    this.embeddingCacheIdentity = options.embeddingConfig !== undefined &&
      options.embeddingConfig.dimensions === options.embeddingProvider.dimensions
      ? createEmbeddingCacheIdentity(options.embeddingConfig)
      : undefined;
    this.completionLock = options.completionLock ?? new Mutex();
    this.eventQueue = options.eventQueue;
    this.integrityPreflight = new IntegrityPreflightService({
      metadataStore: options.metadataStore,
      vectorStore: options.vectorStore,
      dimensions: options.embeddingProvider.dimensions,
      concurrency: this.chunkConcurrency,
      embeddingKeyFor: this.embeddingCacheIdentity?.keyFor,
      l1Embeddings: this.embeddingCache,
      loadEmbeddingSource: (hashes) => options.metadataStore.getEmbeddings([...hashes]),
      prepareFile: async (event, loadContent) => {
        const work = await this.readAndChunkFile(event, loadContent);
        return {
          event: work.event,
          sourceHash: work.sourceIdentityHash,
          merkleHash: work.sourceHash,
          chunks: work.chunks,
          structured: work.structured === undefined ? undefined : {
            generation: {
              generationId: work.structured.generationId,
              schemaVersion: 1,
              parserId: work.structured.parserId,
              parserVersion: work.structured.parserVersion,
              fileHash: work.structured.contentHash,
              fileCompleteness: work.structured.fileCompleteness,
            },
            fileCompleteness: work.structured.fileCompleteness,
            declarations: work.structured.declarations,
            imports: work.structured.imports,
            chunks: work.structured.chunks,
          },
          structuredRetirement: work.structuredRetirement,
          structuredParseFailed: work.structuredParseFailed,
          skipped: work.skipped,
        };
      },
      readSourceHash: async (filePath, loadContent) => {
        const bytes = await options.loadFileBytes?.(filePath);
        const content = bytes === undefined ? await loadContent(filePath) : decodeUtf8(bytes);
        return sha256Hex(bytes ?? new Uint8Array(Buffer.from(content, 'utf8')));
      },
      assertWriterLease: options.assertWriterLease ?? (() => {}),
      queueIsQuiet: () => this.pendingExternalProcessEvents === 0
        && (this.eventQueue === undefined
          || (this.eventQueue.size() === 0 && this.eventQueue.getPostScanQueueSize() === 0)),
      getSignal: () => this.abortController.signal,
      catalogEnabled: options.structuredIndexCoordinator !== undefined,
    });
    this.deadLetterQueue = new DeadLetterQueue({
      metadataStore: options.metadataStore,
      embeddingHealthy: () => this.embeddingHealthy(),
      computeFileHash: (path) => this.computeFileHash(path),
      reprocess: (entry) => this.reprocess(entry),
      metricsHooks: options.metricsHooks,
      completionLock: this.completionLock,
    });
  }

  private safeNotifyMetrics(fn: (hooks: NonNullable<IndexPipelineOptions['metricsHooks']>) => void): void {
    const { metricsHooks } = this.options;
    if (!metricsHooks) return;
    try {
      fn(metricsHooks);
    } catch (err) {
      console.warn('[Nexus Pipeline] Metrics hook failed:', err);
    }
  }

  /** Shared tier is bypassed without a cache identity and during integrity recovery (F-003). Never throws. */
  private sharedTierFor(): SharedEmbeddingTier | undefined {
    if (this.embeddingCacheIdentity === undefined || this.suppressPersistentEmbeddingWrites) return undefined;
    return this.options.sharedEmbeddingCache;
  }

  private lookupSharedEmbeddings(misses: ReadonlyArray<{ hash: string | undefined }>): ReadonlyMap<string, number[]> {
    const tier = this.sharedTierFor();
    const keys = [...new Set(misses.flatMap((miss) => miss.hash === undefined ? [] : [miss.hash]))];
    if (tier === undefined || keys.length === 0) return new Map();
    const dimensions = this.options.embeddingProvider.dimensions;
    let found: ReadonlyMap<string, number[]>;
    try {
      found = tier.lookup(keys, dimensions);
    } catch {
      return new Map();
    }
    const valid = new Map<string, number[]>();
    for (const [key, vector] of found) {
      if (vector.length === dimensions && vector.every(Number.isFinite)) valid.set(key, vector);
    }
    return valid;
  }

  private publishSharedEmbeddings(entries: readonly EmbeddingCacheEntry[]): void {
    const tier = this.sharedTierFor();
    if (tier === undefined) return;
    try {
      tier.publish(entries);
    } catch {
      // Shared publication is best-effort acceleration; it never fails indexing.
    }
  }

  private getL1Cache(hash: string): number[] | undefined {
    if (this.embeddingCacheSize <= 0) {
      return undefined;
    }
    const cached = this.embeddingCache.get(hash);
    if (cached === undefined) {
      return undefined;
    }
    this.embeddingCache.delete(hash);
    this.embeddingCache.set(hash, cached);
    return cached;
  }

  private setL1Cache(hash: string, vector: number[]): void {
    if (this.embeddingCacheSize <= 0) {
      return;
    }
    if (this.embeddingCache.has(hash)) {
      this.embeddingCache.delete(hash);
      this.embeddingCache.set(hash, vector);
      return;
    }
    if (this.embeddingCache.size >= this.embeddingCacheSize) {
      const oldestKey = this.embeddingCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.embeddingCache.delete(oldestKey);
      }
    }
    this.embeddingCache.set(hash, vector);
  }

  start(): void {
    if (this.dlqStopper === undefined) {
      this.dlqStopper = this.deadLetterQueue.startRecoveryLoop();
    }

    if (this.idleCompactionTimer !== undefined) {
      clearTimeout(this.idleCompactionTimer);
    }

    if (this.abortController.signal.aborted) {
      this.abortController = new AbortController();
    }

    this.idleCompactionTimer = this.options.vectorStore.scheduleIdleCompaction(
      async () => {
        await observeRuntimeWork(this.options.observer, 'compaction', async () => {
          try { await this.options.vectorStore.compactIfNeeded(); }
          catch (error) {
            emitRuntimeEvent(this.options.observer, { kind: 'compaction_failed' });
            throw error;
          }
        });
      },
      300_000,
      { waitForUnlock: () => this.mutex.waitForUnlock() },
      this.abortController.signal,
    );
    this.idleCompactionTimer.unref();
  }

  async stop(): Promise<void> {
    this.progress.status = 'stopping';
    this.abortController.abort();

    if (this.idleCompactionTimer !== undefined) {
      clearTimeout(this.idleCompactionTimer);
      this.idleCompactionTimer = undefined;
    }

    if (this.dlqStopper !== undefined) {
      await this.dlqStopper();
      this.dlqStopper = undefined;
    }

    await this.waitForActiveReindex();
    await this.options.vectorStore.close();
    this.progress.status = 'idle';
  }

  private safeLogProgress(msg: string, filePath?: string): void {
    if (!this.options.onProgress) return;
    try {
      this.options.onProgress(msg);
    } catch (error) {
      const context = filePath ? ` for ${filePath}` : '';
      console.error(`[IndexPipeline] Progress logging failed${context}:`, error);
    }
  }

  async processEvents(
    events: IndexEvent[],
    loadContent?: ContentLoader,
    options: ProcessEventsOptions = {},
  ): Promise<ProcessEventsResult> {
    this.pendingExternalProcessEvents += 1;
    try {
      return await this.mutex.runExclusive(() => this.processEventsObserved(events, loadContent, options));
    } finally {
      this.pendingExternalProcessEvents -= 1;
    }
  }

  private async processEventsObserved(
    events: IndexEvent[],
    loadContent: ContentLoader | undefined,
    options: ProcessEventsOptions,
  ): Promise<ProcessEventsResult> {
    const previousSuppression = this.suppressPersistentEmbeddingWrites;
    this.suppressPersistentEmbeddingWrites = previousSuppression || options.integrityRecovery !== undefined;
    try {
      return await observeRuntimeWork(this.options.observer, 'process_events', () =>
        this.processEventsUnobserved(events, loadContent, options));
    } finally {
      this.suppressPersistentEmbeddingWrites = previousSuppression;
    }
  }

  private async processEventsUnobserved(
    events: IndexEvent[], loadContent?: ContentLoader,
    options: ProcessEventsOptions = {},
  ): Promise<ProcessEventsResult> {
    const structuredIndexCoordinator = this.options.structuredIndexCoordinator;
    const metadataStore = this.options.metadataStore;
    const useStructuredFullRebuild = options.fullRebuild === true && structuredIndexCoordinator !== undefined;
    if (useStructuredFullRebuild && !supportsStructuredCatalog(metadataStore)) {
      throw new Error('Structured full rebuild requires structured catalog support');
    }
    const structuredRebuildFiles: FullRebuildFile[] = [];
    const structuredRebuildScannedFiles = new Set<string>();
    const structuredParseFailures: string[] = [];
    if (events.length === 0) {
      if (useStructuredFullRebuild) {
        if (!supportsStructuredCatalog(metadataStore)) {
          throw new Error('Structured full rebuild requires structured catalog support');
        }
        if (!this.isTreeLoaded) {
          await this.merkleTree.load();
          this.isTreeLoaded = true;
        }
        const active = (await metadataStore.getStructuredIndexState()).activeGenerations;
        if (active.size > 0) {
          throw new Error('Structured full rebuild: empty scan cannot retire existing active files');
        }
        if (options.integrityRecovery === undefined) {
          return { chunksIndexed: 0, structuredParseFailures: [], embeddingFailures: [] };
        }
        this.options.assertWriterLease?.();
        const verified = await this.integrityPreflight.assess(
          options.integrityRecovery.scannedEvents,
          options.integrityRecovery.run,
          loadContent as ContentLoader,
          'integrity-recovery',
        );
        if (verified.kind !== 'CORRUPTION_CONFIRMED'
          || verified.request.rebuildEpoch !== options.integrityRecovery.request.rebuildEpoch
          || verified.request.fingerprint !== options.integrityRecovery.request.fingerprint) {
          throw new IntegrityRecoveryAbortedError(
            verified.kind === 'INTEGRITY_UNKNOWN' ? 'input_incomplete' : 'state_changed_before_commit',
          );
        }
        const legacyShadow = await this.options.vectorStore.beginLegacyShadowTable();
        await this.commitStructuredFullRebuild(
          structuredIndexCoordinator,
          structuredRebuildFiles,
          [],
          legacyShadow,
          await metadataStore.getAllNodes(),
        );
      }
      return { chunksIndexed: 0, structuredParseFailures: [], embeddingFailures: [] };
    }

    if (!this.isTreeLoaded) {
      await this.merkleTree.load();
      this.isTreeLoaded = true;
    }
    const merkleSnapshot = useStructuredFullRebuild
      ? await this.options.metadataStore.getAllNodes()
      : undefined;

    const trackProgress = options.trackProgress ?? true;
    if (trackProgress) {
      this.progress.totalFiles = events.length;
      this.progress.processedFiles = 0;
    }

    let chunksIndexed = 0;
    const embeddingFailures: string[] = [];
    let completedSuccessfully = false;

    let legacyShadow: LegacyShadowTable | undefined;
    let initialStructuredRebuildEpoch: number | undefined;
    const deferredMerkleOps: DeferredMerkleOp[] = [];

    try {
      if (useStructuredFullRebuild) {
        if (!supportsStructuredCatalog(metadataStore)) {
          throw new Error('Structured full rebuild requires structured catalog support');
        }
        initialStructuredRebuildEpoch = (await metadataStore.getStructuredIndexState()).rebuildEpoch;
        legacyShadow = await this.options.vectorStore.beginLegacyShadowTable();
      }
      const renameCandidates = MerkleTree.detectRenameCandidates(events);
      const consumedEvents = new Set<IndexEvent>();
      let renamedEventCount = 0;

      if (structuredIndexCoordinator === undefined) {
        for (const candidate of renameCandidates) {
          const affected = await this.options.vectorStore.renameFilePath(candidate.oldPath, candidate.newPath);
          if (affected > 0) {
            await this.merkleTree.move(candidate.oldPath, candidate.newPath, candidate.hash);
            consumedEvents.add(candidate.oldEvent);
            consumedEvents.add(candidate.newEvent);
            renamedEventCount += 2;
          }
        }
      }

      if (renamedEventCount > 0) {
        await this.recordFileFinalization(renamedEventCount);
      }

      if (trackProgress) {
        this.progress.processedFiles += renamedEventCount;
      }

      const pending: IndexEvent[] = [];
      for (const event of events) {
        if (consumedEvents.has(event)) {
          continue;
        }

        if (event.type === 'deleted') {
          if (trackProgress) {
            this.progress.currentFile = event.filePath;
          }
          await this.handleDeleteEvent(event.filePath, useStructuredFullRebuild, legacyShadow, useStructuredFullRebuild ? deferredMerkleOps : undefined);
          await this.recordFileFinalization(1);
          if (trackProgress) {
            this.progress.processedFiles++;
            this.safeNotifyMetrics((h) => { h.onIndexingProgress(this.progress.processedFiles, this.progress.totalFiles, true); });
          }
          continue;
        }

        pending.push(event);
      }

      if (pending.length > 0 && loadContent === undefined) {
        throw new Error('loadContent is required for added/modified events');
      }

      for (let windowStart = 0; windowStart < pending.length; windowStart += this.embedBatchWindowSize) {
        if (this.abortController.signal.aborted) {
          break;
        }
        const window = pending.slice(windowStart, windowStart + this.embedBatchWindowSize);
        const windowResult = await this.processEventWindow(
          window,
          loadContent as ContentLoader,
          trackProgress,
          useStructuredFullRebuild ? structuredRebuildFiles : undefined,
          useStructuredFullRebuild ? structuredRebuildScannedFiles : undefined,
          structuredParseFailures,
          useStructuredFullRebuild ? legacyShadow : undefined,
          useStructuredFullRebuild ? deferredMerkleOps : undefined,
          options.integrityRecovery?.stagedSourceIdentities,
        );
        if (
          !this.abortController.signal.aborted &&
          useStructuredFullRebuild &&
          windowResult.shouldAbortStructuredFullRebuild
        ) {
          if (legacyShadow !== undefined) {
            await this.options.vectorStore.abortLegacyShadowTable(legacyShadow).catch(() => {});
            legacyShadow = undefined;
          }
          const filePaths = windowResult.parseFailures.join(', ');
          throw new Error(`Structured full rebuild aborted: parsing failed for ${filePaths}`);
        }
        chunksIndexed += windowResult.chunksIndexed;
        embeddingFailures.push(...windowResult.embeddingFailures);
        if (trackProgress) {
          this.safeNotifyMetrics((h) => { h.onIndexingProgress(this.progress.processedFiles, this.progress.totalFiles, true); });
        }
        if (trackProgress && this.progress.totalFiles > 1) {
          this.safeLogProgress(`Progress: ${this.progress.processedFiles} / ${this.progress.totalFiles} files`);
        }
      }

      if (useStructuredFullRebuild && !this.abortController.signal.aborted) {
        if (!supportsStructuredCatalog(metadataStore)) {
          throw new Error('Structured full rebuild requires structured catalog support');
        }
        if (structuredParseFailures.length > 0 || embeddingFailures.length > 0) {
          if (legacyShadow !== undefined) {
            await this.options.vectorStore.abortLegacyShadowTable(legacyShadow).catch(() => {});
            legacyShadow = undefined;
          }
          const failures = [...new Set([...structuredParseFailures, ...embeddingFailures])].join(', ');
          throw new Error(`Structured full rebuild aborted: incomplete input for ${failures}`);
        }
        if (legacyShadow === undefined || merkleSnapshot === undefined) {
          throw new Error('Structured full rebuild transaction was not initialized');
        }
        // Full Rebuild retires Active files omitted from input: reject unaccounted omissions.
        const activeBefore = (await metadataStore.getStructuredIndexState()).activeGenerations;
        const explicitlyDeleted = events
          .filter((event) => event.type === 'deleted')
          .map((event) => event.filePath);
        const unaccounted = [...activeBefore.keys()].filter((filePath) =>
          !structuredRebuildScannedFiles.has(filePath)
          && !explicitlyDeleted.some((deletedPath) =>
            filePath === deletedPath || filePath.startsWith(`${deletedPath}/`)));
        if (unaccounted.length > 0) {
          throw new Error(`Structured full rebuild aborted: active files missing from complete scan: ${unaccounted.join(', ')}`);
        }
        if (options.integrityRecovery !== undefined) {
          this.options.assertWriterLease?.();
          const verified = await this.integrityPreflight.assess(
            options.integrityRecovery.scannedEvents,
            options.integrityRecovery.run,
            loadContent as ContentLoader,
            'integrity-recovery',
          );
          if (verified.kind !== 'CORRUPTION_CONFIRMED'
            || verified.request.rebuildEpoch !== options.integrityRecovery.request.rebuildEpoch
            || verified.request.fingerprint !== options.integrityRecovery.request.fingerprint) {
            throw new IntegrityRecoveryAbortedError(
              verified.kind === 'INTEGRITY_UNKNOWN' ? 'input_incomplete' : 'state_changed_before_commit',
            );
          }
          for (const [filePath, sourceHash] of options.integrityRecovery.stagedSourceIdentities) {
            if (verified.sourceIdentities.get(filePath) !== sourceHash) {
              throw new IntegrityRecoveryAbortedError('staged_input_changed');
            }
          }
        }
        await this.commitStructuredFullRebuild(
          structuredIndexCoordinator,
          structuredRebuildFiles,
          deferredMerkleOps,
          legacyShadow,
          merkleSnapshot,
        );
        legacyShadow = undefined;
      }

      completedSuccessfully = !this.abortController.signal.aborted;
      return {
        chunksIndexed,
        structuredParseFailures: [...new Set(structuredParseFailures)],
        embeddingFailures: [...new Set(embeddingFailures)],
      };
    } finally {
      if (legacyShadow !== undefined) {
        let preserveCommittedLegacy = false;
        if (initialStructuredRebuildEpoch !== undefined && supportsStructuredCatalog(metadataStore)) {
          try {
            const state = await metadataStore.getStructuredIndexState();
            preserveCommittedLegacy = state.rebuildState === 'merkle-activated'
              && state.rebuildEpoch > initialStructuredRebuildEpoch;
          } catch (error) {
            preserveCommittedLegacy = true;
            console.error('[IndexPipeline] Could not establish Legacy rollback safety; preserving its backup:', error);
          }
        }
        if (!preserveCommittedLegacy
          && this.options.isWriterLeaseHeld?.() !== false
          && !(options.integrityRecovery !== undefined && this.abortController.signal.aborted)) {
          await this.options.vectorStore.abortLegacyShadowTable(legacyShadow).catch(() => {});
        }
      }
      if (trackProgress) {
        this.progress.currentFile = undefined;
      }
      this.safeNotifyMetrics((h) => { h.onChunksIndexed(chunksIndexed); });

      if (trackProgress) {
        this.safeNotifyMetrics((h) => { h.onIndexingProgress(this.progress.processedFiles, this.progress.totalFiles, false); });
      }

      if (trackProgress && this.progress.totalFiles > 1) {
        if (completedSuccessfully) {
          this.safeLogProgress(`Completed ${this.progress.processedFiles} / ${this.progress.totalFiles} files`);
        } else if (this.abortController.signal.aborted) {
          this.safeLogProgress(`Cancelled after ${this.progress.processedFiles} / ${this.progress.totalFiles} files`);
        } else {
          this.safeLogProgress(`Failed after ${this.progress.processedFiles} / ${this.progress.totalFiles} files`);
        }
      }
    }
  }
  private async readAndChunkFile(
    event: IndexEvent,
    loadContent: ContentLoader,
  ): Promise<FileWork> {
    let fileSize: number | undefined;
    try {
      const fileStat = await fsStat(event.filePath);
      fileSize = fileStat.size;
    } catch {
      // File might not exist on disk, or we are in a test environment with a custom loadContent.
    }

    if (fileSize !== undefined && this.options.maxFileBytes !== undefined && fileSize > this.options.maxFileBytes) {
      return {
        event,
        sourceHash: '',
        sourceIdentityHash: '',
        chunks: [],
        structuredRetirement: false,
        structuredParseFailed: false,
        skipped: true,
        skipReason: `file too large: ${fileSize} bytes`,
      };
    }

    const sourceBytes = this.options.loadFileBytes === undefined
      ? undefined
      : await this.options.loadFileBytes(event.filePath);
    const content = sourceBytes === undefined
      ? await loadContent(event.filePath)
      : decodeUtf8(sourceBytes);
    const sourceHash = await computeStringHash(content);
    const sourceIdentityHash = sha256Hex(sourceBytes ?? new Uint8Array(Buffer.from(content, 'utf8')));
    const indexedEvent = { ...event, contentHash: event.contentHash ?? sourceHash };
    const byteLength = sourceBytes?.byteLength ?? Buffer.byteLength(content, 'utf8');
    if (this.options.maxFileBytes !== undefined && byteLength > this.options.maxFileBytes) {
      return {
        event: indexedEvent,
        sourceHash,
        sourceIdentityHash,
        chunks: [],
        structuredRetirement: false,
        structuredParseFailed: false,
        skipped: true,
        skipReason: `file too large: ${byteLength} bytes`,
      };
    }

    const language = this.detectLanguage(event.filePath);
    this.diagnosticCounter('S06_parse_chunk', 'index.legacy_chunk_files_attempted', 1, 'files', 'attempted');
    let fallbackCount = 0;
    const diagnosticObserver = currentRuntimeDiagnosticContext() === undefined ? undefined : {
      onFallback: (reason: ChunkFallbackReason) => {
        fallbackCount += 1;
        this.diagnosticCounter('S06_parse_chunk', 'index.legacy_fixedline_fallback_attempted', 1, 'files', 'attempted');
        this.diagnosticCounter('S06_parse_chunk', fallbackCounterIds[reason], 1, 'files', 'classified');
      },
      onParserOutcome: (outcome: ParserOutcome) => {
        const semantics = outcome === 'failed' ? 'failed' : outcome === 'succeeded' ? 'succeeded' : 'attempted';
        this.diagnosticCounter('S06_parse_chunk', parserOutcomeCounterIds[outcome], 1, 'calls', semantics);
      },
    };
    const chunks = await this.options.chunker.chunkFiles([
      {
        filePath: event.filePath,
        language,
        content,
      },
    ], diagnosticObserver);
    this.diagnosticCounter('S06_parse_chunk', 'index.legacy_chunk_files_succeeded', 1, 'files', 'succeeded');
    this.diagnosticCounter('S06_parse_chunk', 'index.legacy_chunks_emitted', chunks.length, 'chunks', 'returned');
    this.diagnosticCounter('S06_parse_chunk', 'index.legacy_fixedline_fallback_succeeded', fallbackCount, 'files', 'succeeded');

    let structured: StructuredFileWork | undefined;
    let structuredRetirement = false;
    let structuredParseFailed = false;
    if (this.options.structuredIndexCoordinator !== undefined) {
      const structuredResult = await this.readStructuredFile(
        event.filePath,
        language,
        content,
        sourceBytes ?? new Uint8Array(Buffer.from(content, 'utf8')),
      );
      structured = structuredResult?.kind === 'work' ? structuredResult.work : undefined;
      structuredRetirement = structuredResult?.kind === 'retire';
      structuredParseFailed = structuredResult?.kind === 'parse-failed';
    }

    return {
      event: indexedEvent, sourceHash, sourceIdentityHash, chunks, structured,
      structuredRetirement, structuredParseFailed, skipped: false,
    };
  }

  private diagnosticCounter(
    stageId: string,
    counterId: string,
    delta: number,
    unit: string,
    semantics: 'failed' | 'attempted' | 'succeeded' | 'returned' | 'classified' | 'committed' | 'retained' | 'pending' | 'completed',
  ): void {
    incrementRuntimeDiagnosticCounter({ stageId, counterId, delta, unit, semantics, sampleReason: 'threshold' });
  }

  private async recordFileFinalization(
    count: number,
    outcome?: 'indexed_succeeded' | 'skipped_or_dlq',
  ): Promise<void> {
    await runRuntimeDiagnosticStage('S09_index_settlement', () => {
      this.diagnosticCounter('S09_index_settlement', 'index.pipeline_files_finalized', count, 'files', 'completed');
      if (outcome !== undefined) {
        this.diagnosticCounter('S09_index_settlement', `index.pipeline_files_${outcome}`, count, 'files', outcome === 'indexed_succeeded' ? 'succeeded' : 'classified');
      }
    });
  }

  private async recordSettlementSnapshot(): Promise<void> {
    const queue = this.eventQueue;
    if (queue === undefined) return;
    await runRuntimeDiagnosticStage('S09_index_settlement', () => {
      recordRuntimeDiagnosticProgress({ counterId: 'settlement.queue_pending', value: queue.size(), unit: 'items', semantics: 'pending', sampleReason: 'stage_end' });
      recordRuntimeDiagnosticProgress({ counterId: 'settlement.drain_inflight', value: queue.getDrainInFlightCount(), unit: 'items', semantics: 'pending', sampleReason: 'stage_end' });
      recordRuntimeDiagnosticProgress({ counterId: 'settlement.postscan_pending', value: queue.getPostScanQueueSize(), unit: 'items', semantics: 'pending', sampleReason: 'stage_end' });
      recordRuntimeDiagnosticProgress({ counterId: 'settlement.dropped_events', value: queue.getDroppedEventCount(), unit: 'events', semantics: 'failed', sampleReason: 'stage_end' });
    });
  }

  private async readStructuredFile(
    filePath: string,
    language: string,
    content: string,
    bytes: Uint8Array,
  ): Promise<StructuredReadResult | undefined> {
    const plugin = this.options.pluginRegistry.getLanguagePlugin(filePath);
    if (plugin === undefined || plugin.createStructuredParser === undefined) {
      return undefined;
    }

    let parserAttempted = false;
    let parserOutcomeRecorded = false;
    try {
      const parser = await plugin.createStructuredParser();
      const source: StructuredSource = { filePath, language, bytes, text: content };
      this.diagnosticCounter('S06_parse_chunk', 'index.structured_parse_attempted', 1, 'files', 'attempted');
      parserAttempted = true;
      const result = await parser.parseStructured(source);
      if (result.status === 'ok') {
        this.diagnosticCounter('S06_parse_chunk', 'index.structured_parse_ok', 1, 'files', 'succeeded');
        parserOutcomeRecorded = true;
      } else if (result.status === 'degraded') {
        this.diagnosticCounter('S06_parse_chunk', 'index.structured_parse_degraded', 1, 'files', 'completed');
        parserOutcomeRecorded = true;
      } else {
        this.diagnosticCounter('S06_parse_chunk', 'index.structured_parse_failed', 1, 'files', 'failed');
        parserOutcomeRecorded = true;
        return { kind: 'parse-failed' };
      }
      if (result.status === 'degraded' && result.declarations.length === 0) {
        return { kind: 'parse-failed' };
      }
      if (result.status === 'ok' && result.declarations.length === 0 && result.imports.length === 0) {
        return { kind: 'retire' };
      }

      const fileCompleteness = result.retrievability === 'exact' ? 'complete' : 'partial';
      const generation = result.generation ?? {
        generationId: sha256Hex(bytes),
        schemaVersion: 1 as const,
        parserId: plugin.languageId,
        parserVersion: '1',
        fileHash: sha256Hex(bytes),
        fileCompleteness,
      };

      this.diagnosticCounter('S06_parse_chunk', 'index.structured_chunk_files_attempted', 1, 'files', 'attempted');
      const structuredChunks = await this.options.chunker.chunkStructuredFile(
        { filePath, language, content, bytes },
        { declarations: result.declarations, imports: result.imports },
      );
      this.diagnosticCounter('S06_parse_chunk', 'index.structured_chunk_files_succeeded', 1, 'files', 'succeeded');
      this.diagnosticCounter('S06_parse_chunk', 'index.structured_chunks_emitted', structuredChunks.length, 'chunks', 'returned');

      return {
        kind: 'work',
        work: {
          source,
          generationId: generation.generationId,
          contentHash: generation.fileHash,
          fileCompleteness: generation.fileCompleteness,
          declarations: [...result.declarations],
          imports: [...result.imports],
          parserId: generation.parserId,
          parserVersion: generation.parserVersion,
          chunks: structuredChunks,
        },
      };
    } catch (error) {
      if (parserAttempted && !parserOutcomeRecorded) {
        this.diagnosticCounter('S06_parse_chunk', 'index.structured_parse_failed', 1, 'files', 'failed');
      }
      this.safeLogProgress(
        `Structured parsing failed for ${filePath}: ${error instanceof Error ? error.message : 'unknown'}`,
        filePath,
      );
      return { kind: 'parse-failed' };
    }
  }

  /**
   * Processes a window of added/modified events as a 3-stage pipeline:
   *  Stage 1: read + chunk files concurrently (no shared-state writes).
   *  Stage 2: cache-aware embed — cache hits skip embed(), misses are batched into one embed() call.
   *  Stage 3: serial per-file upsert + merkleTree.update (merkleTree.update is NOT concurrency-safe).
   */
  private async processEventWindow(
    window: IndexEvent[],
    loadContent: ContentLoader,
    trackProgress: boolean,
    structuredRebuildFiles?: FullRebuildFile[],
    structuredRebuildScannedFiles?: Set<string>,
    structuredParseFailures?: string[],
    legacyShadow?: LegacyShadowTable,
    deferredMerkleOps?: DeferredMerkleOp[],
    stagedSourceIdentities?: Map<string, string>,
  ): Promise<ProcessEventWindowResult> {
    // Stage 1: bounded-concurrency read + chunk (no Merkle/vector writes here).
    const limit = pLimit(this.chunkConcurrency);
    const works = await Promise.all(window.map((event) => limit(async () => {
      const readAndChunk = () => this.readAndChunkFile(event, loadContent);
      return currentRuntimeDiagnosticContext() === undefined
        ? await readAndChunk()
        : await runRuntimeDiagnosticStage('S06_parse_chunk', async () => {
          this.diagnosticCounter('S06_parse_chunk', 'index.window_files', 1, 'files', 'attempted');
          return await readAndChunk();
      });
    })));
    for (const work of works) {
      if (stagedSourceIdentities !== undefined && work.skipped) {
        throw new IntegrityRecoveryAbortedError('input_incomplete');
      }
      if (!work.skipped) stagedSourceIdentities?.set(work.event.filePath, work.sourceIdentityHash);
    }

    const windowParseFailures: string[] = [];
    for (const work of works) {
      if (work.structuredParseFailed) {
        windowParseFailures.push(work.event.filePath);
      }
    }
    if (structuredParseFailures !== undefined) {
      structuredParseFailures.push(...windowParseFailures);
    }
    const parseFailures = [...new Set(windowParseFailures)];
    const shouldAbortStructuredFullRebuild =
      structuredRebuildFiles !== undefined && parseFailures.length > 0;
    if (shouldAbortStructuredFullRebuild) {
      // Structured rebuild with parse failures is doomed: abort before embedding (Stage 2).
      return {
        chunksIndexed: 0,
        embeddingFailures: [],
        parseFailures,
        shouldAbortStructuredFullRebuild: true,
      };
    }
    if (structuredRebuildScannedFiles !== undefined) {
      for (const work of works) {
        if (!work.skipped && (work.structured !== undefined || work.structuredRetirement)) {
          structuredRebuildScannedFiles.add(work.event.filePath);
        }
      }
    }

    // Stage 2: L1 (memory) + L2 (persistent) cache-aware embed.
    const toEmbed = works.filter((work) => !work.skipped && (work.chunks.length > 0 || (work.structured?.chunks.length ?? 0) > 0));
    const origins: EmbeddingChunkOrigin[] = this.options.observer === undefined ? [] : toEmbed.flatMap((work) => [
      ...work.chunks.map(() => 'legacy' as const),
      ...(work.structured?.chunks.map(() => 'structured' as const) ?? []),
    ]);
    const allChunks = toEmbed.flatMap((work) => [
      ...work.chunks,
      ...(work.structured?.chunks ?? []),
    ]);
    const cacheLookup = (outcome: EmbeddingCacheOutcome, index: number, key?: string) => {
      this.safeNotifyMetrics((hooks) => { hooks.onEmbeddingCacheLookup?.(outcome, 1); });
      const counterIds: Readonly<Record<EmbeddingCacheOutcome, string>> = {
        l1_hit: 'index.embedding_cache_l1_hits',
        l2_hit: 'index.embedding_cache_l2_hits',
        shared_hit: 'index.embedding_cache_shared_hits',
        miss: 'index.embedding_cache_misses',
      };
      this.diagnosticCounter('S07_embedding_cache', counterIds[outcome], 1, 'occurrences', 'classified');
      if (this.options.observer !== undefined) emitCacheLookup(this.options.observer, origins[index], outcome, key);
    };

    // allChunks index → filePath mapping for precise DLQ routing on embed failure.
    const chunkToFilePath = new Map<number, string>();
    let globalChunkIdx = 0;
    for (const work of toEmbed) {
      for (let i = 0; i < work.chunks.length; i++) {
        chunkToFilePath.set(globalChunkIdx, work.event.filePath);
        globalChunkIdx++;
      }
      if (work.structured !== undefined) {
        for (let i = 0; i < work.structured.chunks.length; i++) {
          chunkToFilePath.set(globalChunkIdx, work.event.filePath);
          globalChunkIdx++;
        }
      }
    }
    // L1 cache check.
    const l1Misses: Array<{ index: number; hash: string | undefined; text: string }> = [];
    const resolvedEmbeddings: (number[] | undefined)[] = await runRuntimeDiagnosticStage('S07_embedding_cache', () => allChunks.map((chunk, i) => {
        const hash = this.embeddingCacheIdentity?.keyFor(chunk.hash);
        const cached = hash === undefined ? undefined : this.getL1Cache(hash);
        if (cached !== undefined) {
          cacheLookup('l1_hit', i, hash);
          return cached;
        }
      l1Misses.push({ index: i, hash, text: chunk.content });
      return undefined;
    }));

    // L2 persistent cache check, then the optional shared tier (#300) for the remaining keyed misses.
    const trueMisses: typeof l1Misses = await runRuntimeDiagnosticStage('S07_embedding_cache', async () => {
      const l2Misses: typeof l1Misses = [];
      if (l1Misses.length > 0) {
        const hashes = l1Misses.flatMap(m => m.hash === undefined ? [] : [m.hash]);
        const l2Cached = hashes.length === 0 ? new Map<string, number[]>()
          : await this.options.metadataStore.getEmbeddings(hashes);
        for (const miss of l1Misses) {
          const vector = miss.hash === undefined ? undefined : l2Cached.get(miss.hash);
          if (vector !== undefined && miss.hash !== undefined) {
            cacheLookup('l2_hit', miss.index, miss.hash);
            resolvedEmbeddings[miss.index] = vector;
            this.setL1Cache(miss.hash, vector);
          } else {
            l2Misses.push(miss);
          }
        }
      }
      const sharedHits = this.lookupSharedEmbeddings(l2Misses);
      const misses: typeof l1Misses = [];
      const writeThrough = new Map<string, number[]>();
      for (const miss of l2Misses) {
        const vector = miss.hash === undefined ? undefined : sharedHits.get(miss.hash);
        if (vector !== undefined && miss.hash !== undefined) {
          cacheLookup('shared_hit', miss.index, miss.hash);
          resolvedEmbeddings[miss.index] = vector;
          writeThrough.set(miss.hash, vector);
        } else {
          cacheLookup('miss', miss.index, miss.hash);
          misses.push(miss);
        }
      }
      // F-003: shared hits reach local L2 (the integrity-preflight source) even when no provider call follows.
      // Local write errors propagate exactly like the provider write path.
      if (writeThrough.size > 0) {
        this.options.assertWriterLease?.();
        await this.options.metadataStore.setEmbeddings([...writeThrough].map(([hash, vector]) => ({ hash, vector })));
        // L1 only after local L2 persisted them; otherwise an L1 hit on retry would bypass the write-through.
        for (const [hash, vector] of writeThrough) this.setL1Cache(hash, vector);
      }
      return misses;
    });

    let allEmbeddings: number[][] = [];
    let embedError: RetryExhaustedError | undefined;
    const failedFilePaths = new Set<string>();
    if (trueMisses.length > 0) {
      try {
        // Collapse misses that share the same compatibility key so each unique input is embedded once.
        // Misses without a key (no cache identity) are never merged.
        const uniqueMisses: typeof trueMisses = [];
        const missSlots: number[] = [];
        const slotByKey = new Map<string, number>();
        for (const miss of trueMisses) {
          const existing = miss.hash === undefined ? undefined : slotByKey.get(miss.hash);
          if (existing !== undefined) {
            missSlots.push(existing);
            continue;
          }
          const slot = uniqueMisses.length;
          uniqueMisses.push(miss);
          missSlots.push(slot);
          if (miss.hash !== undefined) slotByKey.set(miss.hash, slot);
        }
        const missTexts = uniqueMisses.map((m) => m.text);
        const freshEmbeddings = await runRuntimeDiagnosticStage('S07_embedding_cache', async () => {
          this.diagnosticCounter('S07_embedding_cache', 'index.embedding_batches_attempted', 1, 'batches', 'attempted');
          this.diagnosticCounter('S07_embedding_cache', 'index.embedding_inputs_submitted', missTexts.length, 'items', 'attempted');
          let embeddings: number[][];
          try {
            embeddings = await observeEmbeddingBatch(this.options.observer,
              () => uniqueMisses.map((miss) => embeddingInputIdentity(origins[miss.index], miss.hash)),
              () => this.options.embeddingProvider.embed(missTexts, this.abortController.signal));
          } catch (error) {
            this.diagnosticCounter('S07_embedding_cache', 'index.embedding_batches_failed', 1, 'batches', 'failed');
            throw error;
          }
          this.diagnosticCounter('S07_embedding_cache', 'index.embedding_batches_succeeded', 1, 'batches', 'succeeded');
          this.diagnosticCounter('S07_embedding_cache', 'index.embedding_vectors_returned', embeddings.length, 'vectors', 'returned');
          if (embeddings.length === missTexts.length && currentRuntimeDiagnosticContext() !== undefined) {
            const hasInvalidVector = embeddings.some((vector) =>
              vector.length !== this.options.embeddingProvider.dimensions || !vector.every(Number.isFinite),
            );
            if (hasInvalidVector) {
              throw new DimensionMismatchError('Embedding provider returned a vector with invalid dimensions or values');
            }
            this.diagnosticCounter('S07_embedding_cache', 'index.embedding_inputs_completed', missTexts.length, 'items', 'succeeded');
          }
          return embeddings;
        });
        if (freshEmbeddings.length !== missTexts.length) {
          const msg = `Embedding count mismatch: expected ${missTexts.length}, got ${freshEmbeddings.length}`;
          if (trackProgress) {
            this.progress.lastError = msg;
          }
          throw new Error(msg);
        }
        // Write fresh embeddings back into resolvedEmbeddings and both caches.
        const l2Entries: EmbeddingCacheEntry[] = [];
        const persistedSlots = new Set<number>();
        for (const [k, miss] of trueMisses.entries()) {
          const slot = missSlots[k];
          const vec = slot === undefined ? undefined : freshEmbeddings[slot];
          if (slot === undefined || vec === undefined) {
            continue;
          }
          resolvedEmbeddings[miss.index] = vec;
          if (miss.hash !== undefined && !persistedSlots.has(slot)) {
            persistedSlots.add(slot);
            this.setL1Cache(miss.hash, vec);
            l2Entries.push({ hash: miss.hash, vector: vec });
          }
        }
        if (l2Entries.length > 0 && !this.suppressPersistentEmbeddingWrites) {
          this.options.assertWriterLease?.();
          await this.options.metadataStore.setEmbeddings(l2Entries);
          // Publication only after the local L2 write succeeded (F-003).
          this.publishSharedEmbeddings(l2Entries);
        }
      } catch (error) {
        if (error instanceof Error && error.name === 'RetryExhaustedError') {
          embedError = error as RetryExhaustedError;
          for (const miss of trueMisses) {
            const fp = chunkToFilePath.get(miss.index);
            if (fp !== undefined) {
              failedFilePaths.add(fp);
            }
          }
        } else {
          // DimensionMismatchError and any other unexpected error abort the pipeline.
          if (trackProgress) {
            this.progress.lastError = error instanceof Error ? error.message : String(error);
          }
          throw error;
        }
      }
    }

    // Build the flat allEmbeddings array aligned with allChunks (only used in Stage 3).
    allEmbeddings = resolvedEmbeddings as number[][];

    // Stage 3: serial per-file finalization (Merkle + vector writes must not run concurrently).
    let chunksIndexed = 0;
    let embeddingOffset = 0;
    for (const work of works) {
      if (this.abortController.signal.aborted) {
        break;
      }
      this.options.assertWriterLease?.();
      if (trackProgress) {
        this.progress.currentFile = work.event.filePath;
      }

      // Extract embeddings and advance offset regardless of skip or DLQ-routing status to keep aligned
      const legacyCount = work.chunks.length;
      const structuredCount = work.structured?.chunks.length ?? 0;
      const workEmbeddings = allEmbeddings.slice(embeddingOffset, embeddingOffset + legacyCount + structuredCount);
      embeddingOffset += legacyCount + structuredCount;
      const legacyEmbeddings = workEmbeddings.slice(0, legacyCount);
      const structuredEmbeddings = workEmbeddings.slice(legacyCount);

      if (work.skipped) {
        if (trackProgress) {
          this.safeLogProgress(
            `Skipping (${work.skipReason ?? 'file skipped'}): ${work.event.filePath}`,
            work.event.filePath,
          );
        }
        this.skippedFiles.set(work.event.filePath, work.skipReason ?? 'file skipped');
        if (structuredRebuildFiles === undefined && this.options.structuredIndexCoordinator !== undefined) {
          await this.options.structuredIndexCoordinator.deleteFile({ filePath: work.event.filePath });
        } else if (legacyShadow !== undefined) {
          await this.options.vectorStore.stageLegacyShadowDeletions(legacyShadow, { filePaths: [work.event.filePath] });
        } else {
          await this.options.vectorStore.deleteByFilePath(work.event.filePath);
        }
        await this.commitOrDeferMerkleUpdate(work.event.filePath, work.event.contentHash ?? '', deferredMerkleOps);
        if (trackProgress) {
          this.progress.processedFiles++;
        }
        await this.recordFileFinalization(1, 'skipped_or_dlq');
        continue;
      }

      if (failedFilePaths.has(work.event.filePath)) {
        // The window's shared embed batch failed for this file; route to the DLQ.
        this.skippedFiles.set(work.event.filePath, embedError!.message);
        await this.deadLetterQueue.enqueue({
          filePath: work.event.filePath,
          contentHash: work.event.contentHash ?? '',
          errorMessage: embedError!.message,
          attempts: embedError!.attempts,
        });
        if (trackProgress) {
          this.progress.processedFiles++;
        }
        await this.recordFileFinalization(1, 'skipped_or_dlq');
        continue;
      }

      if (
        work.structuredParseFailed &&
        this.options.structuredIndexCoordinator !== undefined &&
        structuredRebuildFiles === undefined
      ) {
        const errorMsg = 'Structured parsing failed';
        this.skippedFiles.set(work.event.filePath, errorMsg);
        await this.deadLetterQueue.enqueue({
          filePath: work.event.filePath,
          contentHash: work.event.contentHash ?? '',
          errorMessage: errorMsg,
          attempts: 1,
        });
        if (trackProgress) {
          this.progress.processedFiles++;
        }
        await this.recordFileFinalization(1, 'skipped_or_dlq');
        continue;
      }

      if (
        work.structuredRetirement &&
        this.options.structuredIndexCoordinator !== undefined &&
        structuredRebuildFiles === undefined
      ) {
        await this.options.structuredIndexCoordinator.deleteFile({ filePath: work.event.filePath });
      }

      if (legacyCount > 0) {
        await runRuntimeDiagnosticStage('S08_storage_write', async () => {
          this.diagnosticCounter('S08_storage_write', 'index.legacy_vector_rows_attempted', legacyCount, 'rows', 'attempted');
          try {
            if (legacyShadow !== undefined) {
              const stagedChunks: ChunkWithEmbedding[] = work.chunks.map((chunk, i) => ({ chunk, vector: legacyEmbeddings[i] ?? [] }));
              await this.options.vectorStore.stageLegacyShadowChunks(legacyShadow, stagedChunks);
            } else {
              await this.options.vectorStore.upsertChunks(work.chunks, legacyEmbeddings, [work.event.filePath]);
            }
          } catch (error) {
            markRuntimeDiagnosticStateIntegrity('unknown');
            throw error;
          }
          this.diagnosticCounter('S08_storage_write', 'index.legacy_vector_rows_write_succeeded', legacyCount, 'rows', 'succeeded');
        });
      }

      if (work.structured !== undefined && this.options.structuredIndexCoordinator !== undefined) {
        if (structuredRebuildFiles !== undefined) {
          structuredRebuildFiles.push({
            source: work.structured.source,
            generationId: work.structured.generationId,
            contentHash: work.structured.contentHash,
            fileCompleteness: work.structured.fileCompleteness,
            declarations: work.structured.declarations,
            imports: work.structured.imports,
            parserId: work.structured.parserId,
            parserVersion: work.structured.parserVersion,
            chunks: work.structured.chunks,
            embeddings: structuredEmbeddings,
          });
        } else {
          await this.options.structuredIndexCoordinator.stageFile({
            source: work.structured.source,
            generationId: work.structured.generationId,
            contentHash: work.structured.contentHash,
            fileCompleteness: work.structured.fileCompleteness,
            declarations: work.structured.declarations,
            imports: work.structured.imports,
            parserId: work.structured.parserId,
            parserVersion: work.structured.parserVersion,
            chunks: work.structured.chunks,
            embeddings: structuredEmbeddings,
          });
          await this.options.structuredIndexCoordinator.activateFile({
            filePath: work.event.filePath,
            generationId: work.structured.generationId,
          });
        }
      }

      if (legacyCount === 0 && structuredCount === 0) {
        // Valid file that produced no chunks (e.g. empty file): drop stale vectors, keep Merkle current.
        if (!work.structuredRetirement) {
          if (legacyShadow !== undefined) {
            await this.options.vectorStore.stageLegacyShadowDeletions(legacyShadow, { filePaths: [work.event.filePath] });
          } else {
            await this.options.vectorStore.deleteByFilePath(work.event.filePath);
          }
        }
        await this.commitOrDeferMerkleUpdate(work.event.filePath, work.event.contentHash ?? '', deferredMerkleOps);
        this.skippedFiles.delete(work.event.filePath);
        if (trackProgress) {
          this.progress.processedFiles++;
        }
        await this.recordFileFinalization(1, 'skipped_or_dlq');
        continue;
      }

      await this.commitOrDeferMerkleUpdate(work.event.filePath, work.event.contentHash ?? '', deferredMerkleOps);
      this.skippedFiles.delete(work.event.filePath);
      chunksIndexed += legacyCount;
      if (trackProgress) {
        this.progress.processedFiles++;
      }
      await this.recordFileFinalization(1, structuredRebuildFiles === undefined ? 'indexed_succeeded' : undefined);
    }

    return {
      chunksIndexed,
      embeddingFailures: [...failedFilePaths],
      parseFailures,
      shouldAbortStructuredFullRebuild: false,
    };
  }

  private async handleDeleteEvent(
    filePath: string,
    deferStructuredRetirement = false,
    legacyShadow?: LegacyShadowTable,
    deferredMerkleOps?: DeferredMerkleOp[],
  ): Promise<void> {
    const existingNode = await this.options.metadataStore.getMerkleNode(filePath);
    if (existingNode?.isDirectory) {
      await this.handleDeletedDirectory(filePath, legacyShadow, deferredMerkleOps);
      return;
    }
    await this.handleDeletedFile(filePath, deferStructuredRetirement, legacyShadow, deferredMerkleOps);
  }

  private async handleDeletedDirectory(
    filePath: string,
    legacyShadow?: LegacyShadowTable,
    deferredMerkleOps?: DeferredMerkleOp[],
  ): Promise<void> {
    const prefix = filePath.endsWith('/') ? filePath : filePath + '/';
    if (legacyShadow !== undefined) {
      await this.options.vectorStore.stageLegacyShadowDeletions(legacyShadow, { pathPrefixes: [prefix] });
    } else {
      await this.options.vectorStore.deleteByPathPrefix(prefix);
    }
    if (deferredMerkleOps !== undefined) {
      deferredMerkleOps.push({ kind: 'subtree-delete', filePath });
    } else {
      await this.merkleTree.remove(filePath);
    }

    this.skippedFiles.delete(filePath);
    await this.deadLetterQueue.removeByPathPrefix(filePath);
    for (const path of this.skippedFiles.keys()) {
      if (path.startsWith(prefix)) {
        this.skippedFiles.delete(path);
      }
    }
  }

  private async handleDeletedFile(
    filePath: string,
    deferStructuredRetirement: boolean,
    legacyShadow?: LegacyShadowTable,
    deferredMerkleOps?: DeferredMerkleOp[],
  ): Promise<void> {
    if (legacyShadow !== undefined) {
      await this.options.vectorStore.stageLegacyShadowDeletions(legacyShadow, { filePaths: [filePath] });
    } else {
      await this.options.vectorStore.deleteByFilePath(filePath);
    }
    if (!deferStructuredRetirement) {
      await this.options.structuredIndexCoordinator?.deleteFile({ filePath });
    }
    if (deferredMerkleOps !== undefined) {
      deferredMerkleOps.push({ kind: 'remove', filePath });
    } else {
      await this.merkleTree.remove(filePath);
    }
    this.skippedFiles.delete(filePath);
    await this.deadLetterQueue.removeByFilePath(filePath);
  }

  private async applyDeferredMerkleOps(ops: readonly DeferredMerkleOp[]): Promise<void> {
    for (const op of ops) {
      this.options.assertWriterLease?.();
      if (op.kind === 'update') {
        await this.merkleTree.update(op.filePath, op.contentHash);
      } else {
        await this.merkleTree.remove(op.filePath);
      }
    }
  }

  private async commitStructuredFullRebuild(
    coordinator: StructuredIndexCoordinator,
    files: readonly FullRebuildFile[],
    deferredMerkleOps: readonly DeferredMerkleOp[],
    legacyShadow: LegacyShadowTable,
    merkleSnapshot: readonly MerkleNodeRow[],
  ): Promise<void> {
    const metadataStore = this.options.metadataStore;
    if (!supportsStructuredCatalog(metadataStore)) {
      throw new Error('Structured full rebuild requires structured catalog support');
    }
    try {
      const retainedChunks = files.reduce((total, file) => total + (file.chunks?.length ?? 0), 0);
      const retainedVectors = files.reduce((total, file) => total + (file.embeddings?.length ?? 0), 0);
      await runRuntimeDiagnosticStage('S08_storage_write', async () => {
        this.diagnosticCounter('S08_storage_write', 'index.full_rebuild_retained_files', files.length, 'files', 'retained');
        this.diagnosticCounter('S08_storage_write', 'index.retained_chunks', retainedChunks, 'chunks', 'retained');
        this.diagnosticCounter('S08_storage_write', 'index.retained_vectors', retainedVectors, 'vectors', 'retained');
        await coordinator.runFullRebuild({
          files: [...files],
          merkleSnapshot,
          assertWriterLease: () => this.options.assertWriterLease?.(),
          isWriterLeaseHeld: () => this.options.isWriterLeaseHeld?.() ?? true,
          beforeCommit: async (rebuildEpoch) => {
            this.options.assertWriterLease?.();
            await runRuntimeDiagnosticStage('S08_storage_write', async () => {
              try {
                await this.options.vectorStore.swapLegacyShadowTable(legacyShadow, rebuildEpoch);
              } catch (error) {
                markRuntimeDiagnosticStateIntegrity('unknown');
                throw error;
              }
            });
          },
          afterCommit: async () => {
            this.options.assertWriterLease?.();
            await this.applyDeferredMerkleOps(deferredMerkleOps);
          },
          beforeRollback: async () => {
            await this.options.vectorStore.abortLegacyShadowTable(legacyShadow);
            this.options.assertWriterLease?.();
            await this.merkleTree.restore(merkleSnapshot, () => this.options.assertWriterLease?.());
          },
        });
      });
      if (files.length > 0) {
        await runRuntimeDiagnosticStage('S09_index_settlement', () => {
          this.diagnosticCounter('S09_index_settlement', 'index.pipeline_files_indexed_succeeded', files.length, 'files', 'succeeded');
        });
      }
      const catalogState = await metadataStore.getStructuredIndexState();
      const catalogFinalizationPending = catalogState.rebuildState === 'merkle-activated';
      let legacyCleanupFailed = catalogFinalizationPending;
      if (!catalogFinalizationPending) {
        await runRuntimeDiagnosticStage('S08_storage_write', async () => {
          try {
            await this.options.vectorStore.finalizeLegacyShadowTable(legacyShadow);
          } catch (error) {
            legacyCleanupFailed = true;
            markRuntimeDiagnosticStateIntegrity('backup_cleanup_failed');
            console.error('[IndexPipeline] Failed to finalize legacy vector backup:', error);
          }
        });
      }
      const integrity = legacyCleanupFailed || catalogState.lastErrorCode === 'structured_backup_cleanup_failed'
        ? 'backup_cleanup_failed' : 'verified';
      await runRuntimeDiagnosticStage('S08_storage_write', () => markRuntimeDiagnosticStateIntegrity(integrity));
    } catch (error) {
      if (this.options.isWriterLeaseHeld?.() === false) throw error;
      // The catalog commit already completed; aborting here would undo only Legacy.
      // Leave its journal and vector backups for startup finalization.
      const state = await metadataStore.getStructuredIndexState();
      if (state.rebuildState === 'merkle-activated') throw error;
      await runRuntimeDiagnosticStage('S08_storage_write', async () => {
        try {
          await this.options.vectorStore.abortLegacyShadowTable(legacyShadow);
        } catch (abortError) {
          markRuntimeDiagnosticStateIntegrity('rollback_incomplete');
          console.error('[IndexPipeline] Failed to roll back legacy vectors:', abortError);
        }
      });
      try {
        await this.merkleTree.restore(merkleSnapshot, () => this.options.assertWriterLease?.());
      } catch (restoreError) {
        await runRuntimeDiagnosticStage('S08_storage_write', () =>
          markRuntimeDiagnosticStateIntegrity('rollback_incomplete'));
        console.error('[IndexPipeline] Failed to restore Merkle metadata:', restoreError);
      }
      throw error;
    }
  }

  private async commitOrDeferMerkleUpdate(
    filePath: string,
    contentHash: string,
    deferredMerkleOps?: DeferredMerkleOp[],
  ): Promise<void> {
    if (deferredMerkleOps !== undefined) {
      deferredMerkleOps.push({ kind: 'update', filePath, contentHash });
      return;
    }
    await this.merkleTree.update(filePath, contentHash);
  }

  private finishNoOp(
    startedAt: string,
    startTime: number,
    eventCount: number,
    fullRebuild: boolean | undefined,
  ): ReindexResult {
    const finishedAt = new Date().toISOString();
    const durationMs = Date.now() - startTime;
    this.progress.processedFiles = eventCount;
    this.progress.totalFiles = eventCount;
    this.progress.status = 'idle';
    this.safeNotifyMetrics((hooks) => {
      hooks.onIndexingProgress(eventCount, eventCount, false);
      hooks.onChunksIndexed(0);
      hooks.onReindexComplete(durationMs, !!fullRebuild);
    });
    return {
      startedAt,
      finishedAt,
      durationMs,
      reconciliation: { added: 0, modified: 0, deleted: 0, unchanged: eventCount },
      chunksIndexed: 0,
    };
  }

  async reindex(
    run: (options?: { fullScan?: boolean; reason?: ReindexOptions['reason'] }) => Promise<IndexEvent[]>,
    loadContent: ContentLoader,
    fullRebuild?: boolean,
    reason: ReindexOptions['reason'] = 'manual',
    integrityRecovery?: IntegrityRecoveryRequest,
  ): Promise<ReindexOperationResult> {
    return observeReindex(this.options.observer, this, () =>
      this.reindexUnobserved(run, loadContent, fullRebuild, reason, integrityRecovery));
  }

  private async reindexUnobserved(
    run: (options?: { fullScan?: boolean; reason?: ReindexOptions['reason'] }) => Promise<IndexEvent[]>,
    loadContent: ContentLoader, fullRebuild?: boolean, reason: ReindexOptions['reason'] = 'manual',
    integrityRecovery?: IntegrityRecoveryRequest,
  ): Promise<ReindexOperationResult> {
    const startedAt = new Date().toISOString();
    const startTime = Date.now();

    try {
      return await tryAcquire(this.mutex).runExclusive(async () => {
        let deferFullScanComplete = fullRebuild === true;
        let releaseFullScanAfterUnknown = false;
        if (integrityRecovery !== undefined && (fullRebuild !== true || reason !== 'integrity-recovery')) {
          if (fullRebuild) this.eventQueue?.releaseFullScan();
          return { status: 'integrity_unknown', reason: 'invalid_recovery_request_context' };
        }
        if (integrityRecovery !== undefined && this.options.structuredIndexCoordinator === undefined) {
          if (fullRebuild) this.eventQueue?.releaseFullScan();
          return { status: 'integrity_unknown', reason: 'safe_full_rebuild_unavailable' };
        }
        this.progress.status = 'running';
        this.progress.processedFiles = 0;
        this.progress.totalFiles = 0;
        this.progress.lastError = undefined;
        this.safeNotifyMetrics((h) => { h.onIndexingProgress(0, 0, true); });
        await this.recordSettlementSnapshot();

        try {
          const scannedEvents = await run({ fullScan: fullRebuild, reason });
          let events = scannedEvents;
          const completeScanInput = scannedEvents.every((event) => event.type === 'added')
            && new Set(scannedEvents.map((event) => event.filePath)).size === scannedEvents.length;
          if (integrityRecovery !== undefined && !completeScanInput) {
            deferFullScanComplete = true;
            releaseFullScanAfterUnknown = true;
            this.progress.status = 'idle';
            this.safeNotifyMetrics((hooks) => {
              hooks.onIndexingProgress(this.progress.processedFiles, this.progress.totalFiles, false);
            });
            return { status: 'integrity_unknown', reason: 'recovery_scan_input_incomplete' };
          }
          if (fullRebuild === true && completeScanInput) {
            const assessment = await this.integrityPreflight.assess(scannedEvents, run, loadContent, reason);
            if (integrityRecovery !== undefined) {
              if (assessment.kind === 'MATCH') {
                deferFullScanComplete = false;
                return this.finishNoOp(startedAt, startTime, scannedEvents.length, fullRebuild);
              }
              if (assessment.kind !== 'CORRUPTION_CONFIRMED'
                || assessment.request.rebuildEpoch !== integrityRecovery.rebuildEpoch
                || assessment.request.fingerprint !== integrityRecovery.fingerprint) {
                releaseFullScanAfterUnknown = true;
                this.progress.status = 'idle';
                this.safeNotifyMetrics((hooks) => {
                  hooks.onIndexingProgress(this.progress.processedFiles, this.progress.totalFiles, false);
                });
                return {
                  status: 'integrity_unknown',
                  reason: assessment.kind === 'INTEGRITY_UNKNOWN' ? assessment.reason : 'recovery_state_changed',
                };
              }
            } else {
              if (assessment.kind === 'MATCH') {
                deferFullScanComplete = false;
                return this.finishNoOp(startedAt, startTime, scannedEvents.length, fullRebuild);
              }
              if (assessment.kind === 'INTEGRITY_UNKNOWN') {
                // A manually requested rebuild may need embeddings for a newly selected model.
                // The preflight still refuses to call this a no-op; continue through the normal
                // transactional rebuild rather than treating the cache miss as corruption.
                if (reason !== 'manual' || assessment.reason !== 'expected_embedding_unavailable') {
                  releaseFullScanAfterUnknown = true;
                  this.progress.status = 'idle';
                  this.safeNotifyMetrics((hooks) => {
                    hooks.onIndexingProgress(this.progress.processedFiles, this.progress.totalFiles, false);
                  });
                  return { status: 'integrity_unknown', reason: assessment.reason };
                }
              }
              if (assessment.kind === 'CORRUPTION_CONFIRMED') {
                if (this.options.structuredIndexCoordinator === undefined) {
                  releaseFullScanAfterUnknown = true;
                  this.progress.status = 'idle';
                  this.safeNotifyMetrics((hooks) => {
                    hooks.onIndexingProgress(this.progress.processedFiles, this.progress.totalFiles, false);
                  });
                  return { status: 'integrity_unknown', reason: 'safe_full_rebuild_unavailable' };
                }
                deferFullScanComplete = true;
                this.progress.status = 'idle';
                this.safeNotifyMetrics((hooks) => {
                  hooks.onIndexingProgress(this.progress.processedFiles, this.progress.totalFiles, false);
                });
                return { status: 'rebuild_required', request: assessment.request };
              }
            }
            const completeEvents = await this.integrityPreflight.completeScanEvents(scannedEvents);
            if (completeEvents === undefined) {
              deferFullScanComplete = true;
              releaseFullScanAfterUnknown = true;
              this.progress.status = 'idle';
              this.safeNotifyMetrics((hooks) => {
                hooks.onIndexingProgress(this.progress.processedFiles, this.progress.totalFiles, false);
              });
              return { status: 'integrity_unknown', reason: 'complete_scan_input_unavailable' };
            }
            events = completeEvents;
          }
          this.options.assertWriterLease?.();
          if (integrityRecovery === undefined) await this.clearPersistedError();
          this.progress.totalFiles = events.length;
          this.safeNotifyMetrics((h) => { h.onIndexingProgress(0, events.length, true); });
          this.safeLogProgress(
            `Starting reindex of ${events.length} files (fullRebuild: ${!!fullRebuild}, reason: ${reason})`,
          );

          const processOptions: ProcessEventsOptions = {
            trackProgress: true,
            fullRebuild,
            ...(integrityRecovery === undefined ? {} : {
              integrityRecovery: {
                request: integrityRecovery, scannedEvents, run, stagedSourceIdentities: new Map<string, string>(),
              },
            }),
          };
          const { chunksIndexed } = await this.processEventsObserved(events, loadContent, processOptions);

          const finishedAt = new Date().toISOString();
          const durationMs = Date.now() - startTime;

          const reconciliation = {
            added: events.filter((e) => e.type === 'added').length,
            modified: events.filter((e) => e.type === 'modified').length,
            deleted: events.filter((e) => e.type === 'deleted').length,
            unchanged: 0,
          };

          try {
            await runRuntimeDiagnosticStage('S09_index_settlement', () =>
              this.options.vectorStore.compactAfterReindex());
          } catch (compactionError) {
            emitRuntimeEvent(this.options.observer, { kind: 'compaction_failed' });
            console.error('Post-reindex compaction failed (non-fatal):', compactionError);
          }

          const completionRecorded = await runRuntimeDiagnosticStage('S09_index_settlement', () =>
            this.recordCompletion(fullRebuild, reason, finishedAt));

          if (!completionRecorded) {
            releaseFullScanAfterUnknown = true;
            this.progress.status = 'idle';
            this.safeNotifyMetrics((h) => { h.onIndexingProgress(this.progress.processedFiles, this.progress.totalFiles, false); });
            return { status: 'incomplete' as const };
          }

          this.safeNotifyMetrics((h) => { h.onReindexComplete(durationMs, !!fullRebuild); });

          deferFullScanComplete = false;
          this.progress.status = 'idle';
          this.safeNotifyMetrics((h) => { h.onIndexingProgress(this.progress.processedFiles, this.progress.totalFiles, false); });
          return {
            startedAt,
            finishedAt,
            durationMs,
            reconciliation,
            chunksIndexed,
          };
        } catch (error) {
          this.progress.status = 'idle';
          this.safeNotifyMetrics((h) => { h.onIndexingProgress(this.progress.processedFiles, this.progress.totalFiles, false); });
          const message = error instanceof Error ? error.message : String(error);
          this.progress.lastError = message;
          if (integrityRecovery !== undefined) {
            releaseFullScanAfterUnknown = true;
            const recoveryReason = error instanceof IntegrityRecoveryAbortedError
              ? error.code
              : this.abortController.signal.aborted || this.options.isWriterLeaseHeld?.() === false
                ? 'writer_lease_lost' : 'recovery_rebuild_failed';
            return { status: 'integrity_unknown', reason: recoveryReason };
          }
          releaseFullScanAfterUnknown = fullRebuild === true;
          if (!this.abortController.signal.aborted && this.options.isWriterLeaseHeld?.() !== false) {
            await this.persistFailure(message);
          }
          this.safeLogProgress(`Reindex failed (${reason}): ${message}`);
          throw error;
        } finally {
          if (fullRebuild && this.eventQueue) {
            if (!deferFullScanComplete) this.eventQueue.markFullScanComplete();
            else if (releaseFullScanAfterUnknown) this.eventQueue.releaseFullScan();
          }
          await this.recordSettlementSnapshot();
        }
      });
    } catch (e) {
      if (e === E_ALREADY_LOCKED) {
        return { status: 'already_running' as const };
      }
      throw e;
    }
  }

  private async recordCompletion(
    fullRebuild: boolean | undefined,
    reason: ReindexOptions['reason'],
    finishedAt: string,
  ): Promise<boolean> {
    const release = await this.completionLock.acquire();
    try {
      const vectorStats = await this.options.vectorStore.getStats();
      const existingStats = await this.options.metadataStore.getIndexStats();
      const nowIso = finishedAt;
      const stats: IndexStatsRow = {
        id: 'primary',
        totalFiles: vectorStats.totalFiles,
        totalChunks: vectorStats.totalChunks,
        lastIndexedAt: nowIso,
        lastFullScanAt: fullRebuild ? nowIso : (existingStats?.lastFullScanAt ?? null),
        overflowCount: existingStats?.overflowCount ?? 0,
        lastError: null,
      };

      this.options.assertWriterLease?.();
      const { dlqEmpty, dlqEntries } =
        await this.options.metadataStore.atomicCompletionCheck(stats);

      const reasonLabel = reason ?? 'manual';
      if (!dlqEmpty) {
        const errorMessage = `Full reindex incomplete: ${dlqEntries.length} dead-letter queue item(s) remain`;
        this.progress.lastError = errorMessage;
        await this.options.metadataStore.setIndexStats({
          ...stats,
          lastIndexedAt: existingStats?.lastIndexedAt ?? null,
          lastFullScanAt: existingStats?.lastFullScanAt ?? null,
          lastError: errorMessage,
        });

        const byPath = new Map<string, { createdAt: string; errorMessage: string }>();
        for (const entry of dlqEntries) {
          const existing = byPath.get(entry.filePath);
          if (existing === undefined || entry.createdAt > existing.createdAt) {
            byPath.set(entry.filePath, {
              createdAt: entry.createdAt,
              errorMessage: entry.errorMessage,
            });
          }
        }
        for (const [filePath, info] of byPath) {
          this.skippedFiles.set(filePath, info.errorMessage);
        }

        this.safeLogProgress(
          `Reindex incomplete (${reasonLabel}): ${dlqEntries.length} DLQ item(s) remain. Completion state NOT saved.`,
        );
        return false;
      }

      this.safeLogProgress(`Reindex completed (${reasonLabel}). index_stats updated.`);
      return true;
    } finally {
      release();
    }
  }

  private async clearPersistedError(): Promise<void> {
    const stats = await this.options.metadataStore.getIndexStats();
    if (stats?.lastError !== null && stats?.lastError !== undefined) {
      await this.options.metadataStore.setIndexStats({ ...stats, lastError: null });
    }
  }

  private async persistFailure(message: string): Promise<void> {
    try {
      const existingStats = await this.options.metadataStore.getIndexStats();
      await this.options.metadataStore.setIndexStats({
        id: 'primary',
        totalFiles: existingStats?.totalFiles ?? 0,
        totalChunks: existingStats?.totalChunks ?? 0,
        lastIndexedAt: existingStats?.lastIndexedAt ?? null,
        lastFullScanAt: existingStats?.lastFullScanAt ?? null,
        overflowCount: existingStats?.overflowCount ?? 0,
        lastError: message,
      });
    } catch (persistError) {
      this.safeLogProgress(
        `Failed to persist reindex failure state: ${persistError instanceof Error ? persistError.message : String(persistError)}`,
      );
    }
  }

  getProgress(): PipelineProgress {
    return { ...this.progress };
  }

  async reconcileOnStartup(): Promise<RuntimeInitializationResult> {
    const startedAt = new Date().toISOString();
    const startTime = Date.now();

    const recovery = await this.options.metadataStore.getFullRebuildRecovery?.();
    if (recovery !== null && recovery !== undefined) {
      const finalized = recovery.phase === 'merkle-activated';
      await this.options.vectorStore.recoverInterruptedFullRebuild(recovery, finalized ? 'finalize' : 'rollback');
      if (finalized) {
        await this.options.metadataStore.finalizeInterruptedFullRebuild?.();
      } else {
        await this.options.metadataStore.recoverInterruptedFullRebuild?.();
      }
    }
    await this.options.vectorStore.cleanupOrphanedRebuildTables?.();
    await this.options.structuredIndexCoordinator?.reconcile();

    if (!this.isTreeLoaded) {
      await this.merkleTree.load();
      this.isTreeLoaded = true;
    }

    const finishedAt = new Date().toISOString();

    return {
      startedAt,
      finishedAt,
      durationMs: Date.now() - startTime,
      reconciliation: {
        added: 0,
        modified: 0,
        deleted: 0,
        unchanged: 0,
      },
      chunksIndexed: 0,
    };
  }

  getSkippedFiles(): ReadonlyMap<string, string> {
    return this.skippedFiles;
  }

  async waitForActiveReindex(): Promise<void> {
    await runRuntimeDiagnosticStage('S09_index_settlement', async () => {
      const release = await this.mutex.acquire();
      release();
    });
  }

  setEventQueue(eventQueue: EventQueue): void {
    this.eventQueue = eventQueue;
  }

  private async embeddingHealthy(): Promise<boolean> {
    return this.options.embeddingProvider.healthCheck();
  }

  private async computeFileHash(filePath: string): Promise<string> {
    return computeFileHashStreaming(filePath);
  }

  private async reprocess(entry: DeadLetterEntry): Promise<void> {
    const result = await this.processEvents(
      [{
        type: 'modified',
        filePath: entry.filePath,
        contentHash: entry.contentHash,
        detectedAt: new Date().toISOString(),
      }],
      (filePath) => readFile(filePath, 'utf8'),
      { trackProgress: false },
    );

    if (result.structuredParseFailures.includes(entry.filePath)) {
      throw new Error(`Structured parsing failed for ${entry.filePath}`);
    }
    if (result.embeddingFailures.includes(entry.filePath)) {
      throw new Error(`Embedding failed for ${entry.filePath}`);
    }
  }


  private detectLanguage(filePath: string): string {
    const plugin = this.options.pluginRegistry.getLanguagePlugin(filePath);
    if (plugin) {
      return plugin.languageId;
    }

    if (filePath.endsWith('.ts') || filePath.endsWith('.tsx')) {
      return 'typescript';
    }

    return 'text';
  }
}
