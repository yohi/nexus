// Nexus #300: shared embedding cache tier — state machine, circuit breaker, capacity skip and bounded GC
// (design §7.4, §8, §14 F-001/F-002). Every method is total: shared-tier failures never reach indexing.
import type { SharedEmbeddingHooks, SharedEmbeddingStateKind } from '../../observability/types.js';
import type { EmbeddingCacheEntry } from '../interfaces/metadata-store.js';
import type { SharedCacheLocation, SharedInactiveReason } from './location.js';
import { SharedEmbeddingStore, SharedStoreError, type SharedStoreErrorCode } from './store.js';

export const REJECT_THRESHOLD = 16;
export const GC_INTERVAL_MS = 60_000;

export type SharedDegradedReason = SharedStoreErrorCode | 'reject_threshold';
export type SharedTierState =
  | { readonly kind: 'disabled' }
  | { readonly kind: 'inactive'; readonly reason: SharedInactiveReason }
  | { readonly kind: 'active' }
  | { readonly kind: 'degraded'; readonly reason: SharedDegradedReason };

export interface SharedEmbeddingTier {
  /** Valid vectors for the requested keys; empty unless active. Never throws. */
  lookup(keys: readonly string[], dimensions: number): Map<string, number[]>;
  /** Best-effort insert-only publication. Never throws. */
  publish(entries: readonly EmbeddingCacheEntry[]): void;
  state(): SharedTierState;
  close(): void;
}

export interface SharedEmbeddingTierInput {
  readonly location: SharedCacheLocation | 'disabled';
  readonly limits: Readonly<{ maxBytes: number; maxUnusedDays: number }>;
  readonly hooks?: SharedEmbeddingHooks;
  readonly log?: (message: string) => void;
  readonly now?: () => number;
}

const describeState = (state: SharedTierState): string =>
  'reason' in state ? `${state.kind} (${state.reason})` : state.kind;

class StoreBackedTier implements SharedEmbeddingTier {
  private current: SharedTierState;
  private store: SharedEmbeddingStore | undefined;
  private rejectedTotal = 0;
  private lastGcAt = Number.NEGATIVE_INFINITY;
  private readonly now: () => number;

  constructor(private readonly input: SharedEmbeddingTierInput) {
    this.now = input.now ?? Date.now;
    const { location } = input;
    if (location === 'disabled') {
      this.current = { kind: 'disabled' };
    } else if (location.status === 'inactive') {
      this.current = { kind: 'inactive', reason: location.reason };
    } else {
      try {
        this.store = SharedEmbeddingStore.open(location.databasePath, { now: this.now });
        this.current = { kind: 'active' };
      } catch (error) {
        this.current = { kind: 'degraded', reason: error instanceof SharedStoreError ? error.code : 'io' };
      }
    }
    this.announce();
  }

  state(): SharedTierState { return this.current; }

  lookup(keys: readonly string[], dimensions: number): Map<string, number[]> {
    const store = this.activeStore();
    if (store === undefined || keys.length === 0) return new Map();
    try {
      const result = store.lookup(keys, dimensions);
      this.emit('rejected', result.rejected);
      this.emit('bytes_read', result.bytesRead);
      this.rejectedTotal += result.rejected;
      if (this.rejectedTotal > REJECT_THRESHOLD) {
        this.degrade('reject_threshold');
        return new Map();
      }
      if (result.vectors.size > 0) store.touch([...result.vectors.keys()]);
      return result.vectors;
    } catch (error) {
      this.fail(error);
      return new Map();
    }
  }

  publish(entries: readonly EmbeddingCacheEntry[]): void {
    const store = this.activeStore();
    if (store === undefined || entries.length === 0) return;
    try {
      if (store.usedBytes() > this.input.limits.maxBytes) {
        // F-002: soft limit on logical usage — skip publication, let GC catch up.
        this.emit('publish_skipped', entries.length);
      } else {
        const result = store.publish(entries);
        this.emit('published', result.inserted);
        this.emit('publish_conflict', result.conflicts);
        this.emit('publish_skipped', result.skippedBusy + result.invalid);
        this.emit('bytes_published', result.bytesWritten);
      }
      this.maybeCollectGarbage(store);
    } catch (error) {
      this.fail(error);
    }
  }

  close(): void {
    this.store?.close();
    this.store = undefined;
  }

  private maybeCollectGarbage(store: SharedEmbeddingStore): void {
    const now = this.now();
    if (now - this.lastGcAt < GC_INTERVAL_MS) return;
    this.lastGcAt = now;
    const result = store.collectGarbage(this.input.limits);
    this.emit('gc_deleted', result.deleted);
  }

  private activeStore(): SharedEmbeddingStore | undefined {
    return this.current.kind === 'active' ? this.store : undefined;
  }

  private fail(error: unknown): void {
    this.degrade(error instanceof SharedStoreError ? error.code : 'io');
  }

  private degrade(reason: SharedDegradedReason): void {
    if (this.current.kind !== 'active') return;
    this.current = { kind: 'degraded', reason };
    this.close();
    this.announce();
  }

  private announce(): void {
    this.input.hooks?.onSharedEmbeddingState?.(this.current.kind satisfies SharedEmbeddingStateKind);
    if (this.current.kind !== 'disabled') this.input.log?.(`[nexus] shared embedding cache: ${describeState(this.current)}`);
  }

  private emit(kind: Parameters<NonNullable<SharedEmbeddingHooks['onSharedEmbeddingCache']>>[0]['kind'], count: number): void {
    if (count > 0) this.input.hooks?.onSharedEmbeddingCache?.({ kind, count });
  }
}

export function createSharedEmbeddingTier(input: SharedEmbeddingTierInput): SharedEmbeddingTier {
  return new StoreBackedTier(input);
}
