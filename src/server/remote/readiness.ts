import { setTimeout as sleep } from 'node:timers/promises';

import { computeStringHash } from '../../indexer/hash.js';
import { decodeUtf8 } from '../../structured/hash.js';
import type { RuntimeDiagnostics } from '../runtime/assembly-types.js';
import type { SourceBoundary } from './source-boundary.js';
import type { ReadinessReason } from './types.js';

type LatchReason = 'SOURCE_MISMATCH' | 'INDEX_MISMATCH' | 'SOURCE_CHANGED';

/** Remote readiness (design §6.5). A latch is permanent for the process lifetime and always wins over markReady. */
export interface RemoteReadiness {
  state(): { readonly ready: true } | { readonly ready: false; readonly reason: ReadinessReason };
  setPending(reason: 'INDEX_PENDING' | 'STORAGE_UNAVAILABLE'): void;
  markReady(expectedEventCount: number): boolean;
  latch(reason: LatchReason): void;
  recordSourceEvent(): void;
  sourceEventCount(): number;
  isLatched(): boolean;
}

export function createRemoteReadiness(): RemoteReadiness {
  let latched: LatchReason | null = null;
  let pending: 'INDEX_PENDING' | 'STORAGE_UNAVAILABLE' | null = 'INDEX_PENDING';
  let events = 0;
  return {
    state() {
      if (latched !== null) return { ready: false, reason: latched };
      if (pending !== null) return { ready: false, reason: pending };
      return { ready: true };
    },
    setPending(reason) {
      pending = reason;
    },
    markReady(expectedEventCount) {
      if (latched !== null || events !== expectedEventCount) return false;
      pending = null;
      return true;
    },
    latch(reason) {
      latched ??= reason;
    },
    recordSourceEvent() {
      events += 1;
    },
    sourceEventCount: () => events,
    isLatched: () => latched !== null,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Readiness step 3 of design §6.5. Storage errors propagate to the caller (→ STORAGE_UNAVAILABLE). */
export async function isRuntimeSettled(
  diagnostics: RuntimeDiagnostics,
  indexStatus: () => Promise<Record<string, unknown>>,
): Promise<boolean> {
  const status = await indexStatus();
  const stats = status.indexStats;
  if (!isRecord(stats) || stats.lastIndexedAt === null || stats.lastIndexedAt === undefined || stats.lastError !== null) {
    return false;
  }
  if (!isRecord(status.pipelineProgress) || status.pipelineProgress.status !== 'idle') return false;
  const structured = status.structuredIndex;
  if (isRecord(structured)) {
    if (structured.status === 'building' || structured.status === 'failed' || structured.status === 'reindex_required') return false;
    if (structured.reindexRequired === true) return false;
  }
  const queue = diagnostics.queueSnapshot();
  if (queue.size !== 0 || queue.postScanSize !== 0 || queue.postScanActive) return false;
  if (diagnostics.pendingDrainCount() !== 0) return false;
  const recovery = await diagnostics.metadataStore.getFullRebuildRecovery?.();
  return recovery === null || recovery === undefined;
}

/**
 * Startup index consistency (design §6.5): every indexed file is eligible, verifies against the approved blob, and
 * its Merkle content hash equals the xxhash64 of the verified bytes.
 */
export async function checkIndexConsistency(
  files: ReadonlyArray<{ readonly path: string; readonly hash: string }>,
  boundary: SourceBoundary,
): Promise<'ok' | 'mismatch'> {
  for (const file of files) {
    const bytes = await boundary.verifiedBytes(file.path);
    if (bytes === null || (await computeStringHash(decodeUtf8(bytes))) !== file.hash) return 'mismatch';
  }
  return 'ok';
}

/**
 * Periodic source sweep after readiness (residual-risk mitigation for design §6.5): re-verifies every approved path
 * so a change the watcher missed (event throttling, a write that bypasses inotify) still latches. Cached files cost
 * one lstat each while unchanged; any metadata change forces a byte comparison, and a mismatch reaches the
 * boundary's onMismatch (SOURCE_MISMATCH). Returns when latched or aborted.
 */
export async function sweepApprovedSources(opts: {
  readonly readiness: RemoteReadiness;
  readonly boundary: SourceBoundary;
  readonly intervalMs: number;
  readonly signal: AbortSignal;
}): Promise<void> {
  while (!opts.signal.aborted && !opts.readiness.isLatched()) {
    try {
      await sleep(opts.intervalMs, undefined, { signal: opts.signal });
    } catch {
      return;
    }
    if (opts.signal.aborted || opts.readiness.isLatched()) return;
    if ((await opts.boundary.verifyAll()) !== 'ok') {
      opts.readiness.latch('SOURCE_MISMATCH');
      return;
    }
  }
}
