import { rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { computeBytesHash, computeStringHash } from '../../../../src/indexer/hash.js';
import { loadApprovedTree } from '../../../../src/server/remote/git.js';
import { checkIndexConsistency, createRemoteReadiness, isRuntimeSettled, sweepApprovedSources } from '../../../../src/server/remote/readiness.js';
import { createSourceBoundary } from '../../../../src/server/remote/source-boundary.js';
import type { RuntimeDiagnostics } from '../../../../src/server/runtime/assembly-types.js';
import { createRepo } from './git-fixture.js';

const cleanup: string[] = [];
afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('computeBytesHash', () => {
  it('matches the pipeline content hash for UTF-8 source', async () => {
    const text = 'export const a = 1;\n日本語\n';
    expect(await computeBytesHash(Buffer.from(text, 'utf8'))).toBe(await computeStringHash(text));
  });
});

describe('RemoteReadiness', () => {
  it('starts INDEX_PENDING', () => {
    expect(createRemoteReadiness().state()).toEqual({ ready: false, reason: 'INDEX_PENDING' });
  });

  it('markReady succeeds with an unchanged event count', () => {
    const readiness = createRemoteReadiness();
    expect(readiness.markReady(readiness.sourceEventCount())).toBe(true);
    expect(readiness.state()).toEqual({ ready: true });
  });

  it('latch is permanent', () => {
    const readiness = createRemoteReadiness();
    readiness.markReady(0);
    readiness.latch('SOURCE_CHANGED');
    expect(readiness.state()).toEqual({ ready: false, reason: 'SOURCE_CHANGED' });
    expect(readiness.isLatched()).toBe(true);
    readiness.setPending('INDEX_PENDING');
    readiness.latch('INDEX_MISMATCH');
    expect(readiness.markReady(readiness.sourceEventCount())).toBe(false);
    expect(readiness.state()).toEqual({ ready: false, reason: 'SOURCE_CHANGED' });
  });

  it('markReady fails when a source event happened after the count was taken', () => {
    const readiness = createRemoteReadiness();
    const before = readiness.sourceEventCount();
    readiness.recordSourceEvent();
    expect(readiness.markReady(before)).toBe(false);
    expect(readiness.state().ready).toBe(false);
  });

  it('setPending moves a ready service back to pending without latching', () => {
    const readiness = createRemoteReadiness();
    readiness.markReady(0);
    readiness.setPending('STORAGE_UNAVAILABLE');
    expect(readiness.state()).toEqual({ ready: false, reason: 'STORAGE_UNAVAILABLE' });
    expect(readiness.isLatched()).toBe(false);
  });
});

describe('isRuntimeSettled', () => {
  const settledStatus = {
    indexStats: { lastIndexedAt: '2026-12-10T00:00:00.000Z', lastError: null },
    pipelineProgress: { status: 'idle' },
    structuredIndex: { status: 'idle', reindexRequired: false },
  };
  const diagnostics = (overrides: { size?: number; postScanSize?: number; postScanActive?: boolean; pending?: number; recovery?: unknown } = {}) =>
    ({
      queueSnapshot: () => ({ size: overrides.size ?? 0, postScanSize: overrides.postScanSize ?? 0, dropped: 0, state: 'normal', postScanActive: overrides.postScanActive ?? false }),
      pendingDrainCount: () => overrides.pending ?? 0,
      metadataStore: { getFullRebuildRecovery: () => Promise.resolve(overrides.recovery ?? null) },
    }) as unknown as RuntimeDiagnostics;

  it('is true when every condition holds', async () => {
    expect(await isRuntimeSettled(diagnostics(), () => Promise.resolve(settledStatus))).toBe(true);
  });

  it('is false when progress is idle but queue size, postScan, pendingDrainCount or full-rebuild recovery is pending', async () => {
    const status = () => Promise.resolve(settledStatus);
    expect(await isRuntimeSettled(diagnostics({ size: 1 }), status)).toBe(false);
    expect(await isRuntimeSettled(diagnostics({ postScanSize: 1 }), status)).toBe(false);
    expect(await isRuntimeSettled(diagnostics({ postScanActive: true }), status)).toBe(false);
    expect(await isRuntimeSettled(diagnostics({ pending: 1 }), status)).toBe(false);
    expect(await isRuntimeSettled(diagnostics({ recovery: { id: 'r' } }), status)).toBe(false);
  });

  it('is false for unindexed, errored, running or structured-building states', async () => {
    const d = diagnostics();
    const variant = (patch: Record<string, unknown>) => () => Promise.resolve({ ...settledStatus, ...patch });
    expect(await isRuntimeSettled(d, variant({ indexStats: null }))).toBe(false);
    expect(await isRuntimeSettled(d, variant({ indexStats: { lastIndexedAt: null, lastError: null } }))).toBe(false);
    expect(await isRuntimeSettled(d, variant({ indexStats: { lastIndexedAt: 'x', lastError: 'boom' } }))).toBe(false);
    expect(await isRuntimeSettled(d, variant({ pipelineProgress: { status: 'running' } }))).toBe(false);
    for (const status of ['building', 'failed', 'reindex_required']) {
      expect(await isRuntimeSettled(d, variant({ structuredIndex: { status, reindexRequired: false } }))).toBe(false);
    }
    expect(await isRuntimeSettled(d, variant({ structuredIndex: { status: 'idle', reindexRequired: true } }))).toBe(false);
  });

  it('propagates storage errors', async () => {
    await expect(isRuntimeSettled(diagnostics(), () => Promise.reject(new Error('database is locked')))).rejects.toThrow();
  });
});

describe('checkIndexConsistency', () => {
  it('matches the pipeline content hash when approved UTF-8 source has a BOM', async () => {
    const text = '\uFEFFexport const a = 1;\n';
    const { root, head } = await createRepo({ 'src/a.ts': text });
    cleanup.push(root);
    const boundary = await createSourceBoundary({
      root,
      approvedTree: await loadApprovedTree(root, head),
      onMismatch: () => undefined,
    });

    expect(await checkIndexConsistency(
      [{ path: 'src/a.ts', hash: await computeStringHash('export const a = 1;\n') }],
      boundary,
    )).toBe('ok');
  });

  const setup = async () => {
    const { root, head } = await createRepo({ 'src/a.ts': 'export const a = 1;\n', '.env': 'S=1\n' });
    cleanup.push(root);
    const boundary = await createSourceBoundary({ root, approvedTree: await loadApprovedTree(root, head), onMismatch: () => undefined });
    return { root, boundary };
  };

  it('ok when every indexed path verifies and hashes match', async () => {
    const { boundary } = await setup();
    const hash = await computeStringHash('export const a = 1;\n');
    expect(await checkIndexConsistency([{ path: 'src/a.ts', hash }], boundary)).toBe('ok');
  });

  it('mismatch for a path outside the tree, a denied path, a hash difference', async () => {
    const { root, boundary } = await setup();
    const hash = await computeStringHash('export const a = 1;\n');
    await writeFile(path.join(root, 'extra.ts'), 'x');
    expect(await checkIndexConsistency([{ path: 'extra.ts', hash }], boundary)).toBe('mismatch');
    expect(await checkIndexConsistency([{ path: '.env', hash: await computeStringHash('S=1\n') }], boundary)).toBe('mismatch');
    expect(await checkIndexConsistency([{ path: 'src/a.ts', hash: '0'.repeat(16) }], boundary)).toBe('mismatch');
  });
});

describe('sweepApprovedSources', () => {
  const setup = async () => {
    const { root, head } = await createRepo({ 'src/a.ts': 'export const a = 1;\n' });
    cleanup.push(root);
    const readiness = createRemoteReadiness();
    const boundary = await createSourceBoundary({
      root, approvedTree: await loadApprovedTree(root, head), onMismatch: () => readiness.latch('SOURCE_MISMATCH'),
    });
    expect(await boundary.verifyAll()).toBe('ok');
    expect(readiness.markReady(0)).toBe(true);
    return { root, boundary, readiness };
  };

  it('latches SOURCE_MISMATCH for a change the watcher never reported (mtime restored)', async () => {
    const { root, boundary, readiness } = await setup();
    const controller = new AbortController();
    const sweeping = sweepApprovedSources({ readiness, boundary, intervalMs: 10, signal: controller.signal });
    const file = path.join(root, 'src/a.ts');
    const before = await stat(file);
    await writeFile(file, 'export const a = 2;\n');
    await utimes(file, before.atime, before.mtime);
    await vi.waitFor(() => {
      expect(readiness.state()).toEqual({ ready: false, reason: 'SOURCE_MISMATCH' });
    }, { timeout: 5000 });
    await sweeping;
    controller.abort();
  });

  it('keeps readiness while sources are unchanged and stops on abort', async () => {
    const { boundary, readiness } = await setup();
    const controller = new AbortController();
    const sweeping = sweepApprovedSources({ readiness, boundary, intervalMs: 5, signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(readiness.state()).toEqual({ ready: true });
    controller.abort();
    await expect(sweeping).resolves.toBeUndefined();
  });
});
