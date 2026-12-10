import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadApprovedTree } from '../../../../src/server/remote/git.js';
import { createSlotGate, runWithSlot, type Slot } from '../../../../src/server/remote/slots.js';
import { createSourceBoundary, type SourceBoundary } from '../../../../src/server/remote/source-boundary.js';
import { createRemoteToolHandlers, remoteErrorResult } from '../../../../src/server/remote/tools.js';
import { DEFAULT_REMOTE_LIMITS, type RemoteLimits, type RemoteToolName } from '../../../../src/server/remote/types.js';
import type { ToolName } from '../../../../src/server/tools/registry/definitions.js';
import { errorResult, toolResult } from '../../../../src/server/tools/tool-support.js';
import type { NexusToolCallResult, ToolHandler } from '../../../../src/server/tools/types.js';
import { createRepo } from './git-fixture.js';

const A_TS = 'import { x } from "./x";\nimport { y } from "./y";\n\nexport function alpha() {\n  return "/etc/hosts";\n}\n';
const B_TS = 'export const b = 2;\n';
const FILES = { 'src/a.ts': A_TS, 'src/b.ts': B_TS, '.env': 'SECRET=1\n' };

let root: string;
let latches: string[];
let base: Partial<Record<ToolName, ToolHandler>>;
let latched: boolean;

beforeEach(async () => {
  root = (await createRepo(FILES)).root;
  latches = [];
  base = {};
  latched = false;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

const build = async (
  limits: Partial<RemoteLimits> = {},
  onBoundary?: (boundary: SourceBoundary) => void,
  extraSensitiveLiterals: readonly string[] = [],
) => {
  const tree = await loadApprovedTree(root, 'HEAD');
  const boundary = await createSourceBoundary({ root, approvedTree: tree, onMismatch: () => latches.push('SOURCE_MISMATCH') });
  onBoundary?.(boundary);
  return createRemoteToolHandlers({
    base: base as Record<ToolName, ToolHandler>,
    boundary,
    limits: { ...DEFAULT_REMOTE_LIMITS, ...limits },
    sensitiveLiterals: [root, '/srv/nexus-storage', '/home/service', ...extraSensitiveLiterals],
    isLatched: () => latched,
    // Records only: the production latch also flips readiness, which the in-flight latch tests cover.
    latch: (reason) => {
      latches.push(reason);
    },
  });
};

const call = async (name: RemoteToolName, args: unknown, limits: Partial<RemoteLimits> = {}): Promise<NexusToolCallResult> =>
  (await build(limits))[name](args);

const codeOf = (result: NexusToolCallResult): unknown => result.structuredContent?.['code'];
const ok = (value: object) => vi.fn<ToolHandler>(() => Promise.resolve(toolResult(value)));

const chunk = (filePath: string, content: string, startLine: number, endLine: number, extra: Record<string, unknown> = {}) => ({
  id: `${filePath}:${String(startLine)}`,
  filePath,
  content,
  language: 'typescript',
  symbolKind: 'function',
  startLine,
  endLine,
  hash: `${filePath}:hash`,
  ...extra,
});

describe('remoteErrorResult', () => {
  it('carries the fixed message', () => {
    expect(remoteErrorResult('REMOTE_NOT_FOUND').structuredContent).toEqual({ error: true, code: 'REMOTE_NOT_FOUND', message: 'Not found.' });
    expect(remoteErrorResult('REMOTE_NOT_FOUND').isError).toBe(true);
  });
});

describe('path tools', () => {
  it('get_context denies ineligible paths before calling base', async () => {
    base.get_context = ok({});
    await writeFile(path.join(root, 'untracked.ts'), 'x');
    for (const filePath of ['.env', '../x', 'untracked.ts', '/etc/passwd']) {
      expect(codeOf(await call('get_context', { filePath }))).toBe('REMOTE_NOT_FOUND');
    }
    expect(base.get_context).not.toHaveBeenCalled();
    expect(latches).toEqual([]);
  });

  it('get_context passes the normalised path and returns verified content', async () => {
    base.get_context = vi.fn<ToolHandler>((args) => {
      const { filePath } = args as { filePath: string };
      return Promise.resolve(toolResult({ filePath, content: 'export function alpha() {\n  return "/etc/hosts";', startLine: 4, endLine: 5 }));
    });
    const result = await call('get_context', { filePath: './src//a.ts', startLine: 4, endLine: 5 });
    expect(result.isError).toBeUndefined();
    expect(base.get_context).toHaveBeenCalledWith(expect.objectContaining({ filePath: 'src/a.ts' }), expect.anything());
    expect(result.structuredContent?.['content']).toContain('/etc/hosts');
  });

  it('get_context content differing from verified lines returns REMOTE_UNAVAILABLE', async () => {
    base.get_context = ok({ filePath: 'src/a.ts', content: 'tampered', startLine: 1, endLine: 1 });
    expect(codeOf(await call('get_context', { filePath: 'src/a.ts' }))).toBe('REMOTE_UNAVAILABLE');
    expect(latches).toContain('SOURCE_MISMATCH');
  });

  it('get_context deferred summary is checked against the preview range', async () => {
    base.get_context = ok({ filePath: 'src/b.ts', mode: 'deferred', totalLines: 2, summary: 'export const b = 2;\n', previewStartLine: 1, previewEndLine: 2, hint: 'h' });
    expect((await call('get_context', { filePath: 'src/b.ts', mode: 'deferred' })).isError).toBeUndefined();
    base.get_context = ok({ filePath: 'src/b.ts', mode: 'deferred', totalLines: 2, summary: 'other', previewStartLine: 1, previewEndLine: 2, hint: 'h' });
    expect(codeOf(await call('get_context', { filePath: 'src/b.ts', mode: 'deferred' }))).toBe('REMOTE_UNAVAILABLE');
  });

  it('get_file_outline with a mismatching approved file is unavailable', async () => {
    base.get_file_outline = ok({});
    await writeFile(path.join(root, 'src/b.ts'), 'export const b = 3;\n');
    expect(codeOf(await call('get_file_outline', { filePath: 'src/b.ts' }))).toBe('REMOTE_UNAVAILABLE');
    expect(base.get_file_outline).not.toHaveBeenCalled();
    expect(latches).toContain('SOURCE_MISMATCH');
  });
});

describe('error mapping', () => {
  it('base error without code maps to the remote code', async () => {
    for (const [message, code] of [
      ['ENOENT: no such file', 'REMOTE_NOT_FOUND'],
      ['database is locked', 'REMOTE_UNAVAILABLE'],
      ['Invalid line range: startLine (9) is greater than endLine (2)', 'REMOTE_NOT_FOUND'],
      ['boom', 'REMOTE_INTERNAL'],
    ] as const) {
      base.grep_search = vi.fn<ToolHandler>(() => Promise.resolve(errorResult(new Error(message))));
      const result = await call('grep_search', { pattern: 'x' });
      expect(codeOf(result)).toBe(code);
      expect(JSON.stringify(result)).not.toContain(message);
    }
  });

  it('a base handler that throws synchronously maps to REMOTE_INTERNAL and releases its slot', async () => {
    base.index_status = vi.fn<ToolHandler>(() => {
      throw new Error(`sync failure at ${root}`);
    });
    const gate = createSlotGate({ maxConcurrentRequests: 1, perPrincipalConcurrency: 1 });
    const slot = gate.acquire('a') as Slot;
    const handlers = await build();
    const result = await runWithSlot(slot, () => handlers.index_status({}));
    expect(codeOf(result)).toBe('REMOTE_INTERNAL');
    expect(JSON.stringify(result)).not.toContain(root);
    expect(gate.acquire('b')).toBe('global_full');
    slot.release();
    const nextSlot = gate.acquire('b');
    expect(typeof nextSlot).toBe('object');
    if (typeof nextSlot === 'object') nextSlot.release();
  });

  it('thrown base error maps to REMOTE_INTERNAL', async () => {
    base.index_status = vi.fn<ToolHandler>(() => Promise.reject(new Error(`failed at ${root}`)));
    const result = await call('index_status', {});
    expect(codeOf(result)).toBe('REMOTE_INTERNAL');
    expect(JSON.stringify(result)).not.toContain(root);
  });
});

describe('provenance', () => {
  it('stale vector chunk is dropped and latches INDEX_MISMATCH', async () => {
    base.semantic_search = ok({
      results: [
        { chunk: chunk('src/a.ts', 'export function alpha() {\n  return "/etc/hosts";\n}', 4, 6), score: 0.9, source: 'semantic' },
        { chunk: chunk('src/b.ts', 'export const b = 1;', 1, 1, { generationId: 'g1' }), score: 0.8, source: 'semantic' },
      ],
    });
    const result = await call('semantic_search', { query: 'q' });
    const results = result.structuredContent?.['results'] as Array<{ chunk: { filePath: string } }>;
    expect(results.map((r) => r.chunk.filePath)).toEqual(['src/a.ts']);
    expect(latches).toContain('INDEX_MISMATCH');
  });

  it('legacy vector row without generationId containing non-approved text is dropped', async () => {
    base.semantic_search = ok({ results: [{ chunk: chunk('src/b.ts', 'const secret = 1;', 1, 1), score: 1, source: 'semantic' }] });
    const result = await call('semantic_search', { query: 'q' });
    expect(result.structuredContent?.['results']).toEqual([]);
    expect(latches).toContain('INDEX_MISMATCH');
  });

  it('chunks that were trimmed or joined from separate lines still verify', async () => {
    base.semantic_search = ok({ results: [{ chunk: chunk('src/a.ts', 'import { x } from "./x";\nimport { y } from "./y";', 1, 2), score: 1, source: 'semantic' }] });
    const result = await call('semantic_search', { query: 'q' });
    expect(result.structuredContent?.['results']).toHaveLength(1);
    expect(latches).toEqual([]);
  });

  it('does not reuse an approved line to validate duplicate chunk lines', async () => {
    base.semantic_search = ok({
      results: [{ chunk: chunk('src/b.ts', 'export const b = 2;\nexport const b = 2;', 1, 1), score: 1, source: 'semantic' }],
    });
    const result = await call('semantic_search', { query: 'q' });
    expect(result.structuredContent?.['results']).toEqual([]);
    expect(latches).toContain('INDEX_MISMATCH');
  });

  it('search items for ineligible paths are dropped without a latch', async () => {
    base.semantic_search = ok({ results: [{ chunk: chunk('.env', 'SECRET=1', 1, 1), score: 1, source: 'semantic' }] });
    const result = await call('semantic_search', { query: 'q' });
    expect(result.structuredContent?.['results']).toEqual([]);
    expect(latches).toEqual([]);
  });

  it('grep matches with absolute paths are returned relative and projected', async () => {
    base.grep_search = ok({ matches: [{ filePath: path.join(root, 'src/b.ts'), lineNumber: 1, lineText: 'export const b = 2;\n', submatches: [{ start: 0, end: 6, match: 'export' }] }] });
    const result = await call('grep_search', { pattern: 'export' });
    expect(result.structuredContent).toEqual({ matches: [{ filePath: 'src/b.ts', lineNumber: 1, lineText: 'export const b = 2;\n', submatches: [{ start: 0, end: 6, match: 'export' }] }] });
  });

  it('grep lineText differing from verified lines latches SOURCE_MISMATCH and is not returned', async () => {
    base.grep_search = ok({ matches: [{ filePath: 'src/b.ts', lineNumber: 1, lineText: 'export const b = 9;\n', submatches: [] }] });
    const result = await call('grep_search', { pattern: 'x' });
    expect(result.structuredContent).toEqual({ matches: [] });
    expect(latches).toContain('SOURCE_MISMATCH');
  });

  it('hybrid snippet differing from verified lines latches SOURCE_MISMATCH and is not returned', async () => {
    const item = (snippet: string) => ({
      chunk: chunk(path.join(root, 'src/b.ts'), 'export const b = 2;\n', 1, 1),
      score: 1, source: 'grep', rank: 1, reciprocalRankScore: 0.5, snippet, snippetStartLine: 1, snippetEndLine: 2,
    });
    base.hybrid_search = ok({ query: 'q', tookMs: 1, results: [item('export const b = 2;\n')] });
    const good = await call('hybrid_search', { query: 'q' });
    const results = good.structuredContent?.['results'] as Array<Record<string, unknown>>;
    expect(results).toHaveLength(1);
    expect(JSON.stringify(good)).not.toContain(root);
    expect(latches).toEqual([]);

    base.hybrid_search = ok({ query: 'q', tookMs: 1, results: [item('tampered')] });
    const bad = await call('hybrid_search', { query: 'q' });
    expect(bad.structuredContent?.['results']).toEqual([]);
    expect(latches).toContain('SOURCE_MISMATCH');
  });

  it('structured result with an ineligible nested filePath → REMOTE_NOT_FOUND', async () => {
    base.get_symbol_source = ok({ status: 'ok', filePath: '.env', source: 'SECRET=1', startByte: 0, endByte: 8 });
    expect(codeOf(await call('get_symbol_source', { symbolId: 'symbol_v1_x' }))).toBe('REMOTE_NOT_FOUND');
  });

  it('structured result with source text not in the file → REMOTE_UNAVAILABLE', async () => {
    base.get_symbol_source = ok({ status: 'ok', filePath: 'src/b.ts', source: 'export const b = 7;', startByte: 0, endByte: 19 });
    expect(codeOf(await call('get_symbol_source', { symbolId: 'symbol_v1_x' }))).toBe('REMOTE_UNAVAILABLE');
    expect(latches).toContain('SOURCE_MISMATCH');
  });

  it('structured symbol source from the approved file is returned', async () => {
    base.get_symbol_source = ok({ status: 'ok', filePath: 'src/b.ts', source: 'export const b = 2;', startByte: 0, endByte: 19 });
    const result = await call('get_symbol_source', { symbolId: 'symbol_v1_x' });
    expect(result.structuredContent?.['source']).toBe('export const b = 2;');
  });

  it('get_symbol_context context is rebuilt from the verified import slices', async () => {
    const importOne = 'import { x } from "./x";';
    const importTwo = 'import { y } from "./y";';
    const symbol = 'export function alpha() {\n  return "/etc/hosts";\n}';
    const startOne = A_TS.indexOf(importOne);
    const startTwo = A_TS.indexOf(importTwo);
    const imports = [
      { id: 'i1', moduleSpecifier: './x', startByte: startOne, endByte: startOne + importOne.length },
      { id: 'i2', moduleSpecifier: './y', startByte: startTwo, endByte: startTwo + importTwo.length },
    ];
    base.get_symbol_context = ok({ status: 'ok', filePath: 'src/a.ts', context: `${importOne}\n${importTwo}\n\n${symbol}`, imports });
    expect((await call('get_symbol_context', { symbolId: 'symbol_v1_x', tokenBudget: 100 })).isError).toBeUndefined();

    base.get_symbol_context = ok({ status: 'ok', filePath: 'src/a.ts', context: `import { secret } from "./s";\n\n${symbol}`, imports });
    expect(codeOf(await call('get_symbol_context', { symbolId: 'symbol_v1_x', tokenBudget: 100 }))).toBe('REMOTE_UNAVAILABLE');
  });
});

describe('index_status projection', () => {
  it('index_status projection key sets', async () => {
    base.index_status = ok({
      indexStats: { id: 'primary', totalFiles: 2, totalChunks: 3, lastIndexedAt: '2026-12-10T00:00:00.000Z', lastFullScanAt: null, overflowCount: 0, lastError: `failed ${root}` },
      vectorStats: { totalChunks: 3, totalFiles: 2, dimensions: 8, fragmentationRatio: 0, lastCompactedAt: '2026-12-10T00:00:00.000Z' },
      skippedFiles: 1,
      pluginHealth: [{ name: 'x', healthy: false, detail: root }],
      pipelineProgress: { totalFiles: 2, processedFiles: 2, currentFile: `${root}/src/a.ts`, status: 'idle', lastError: 'boom' },
      structuredIndex: { schemaVersion: 1, targetSchemaVersion: 1, status: 'idle', rebuildState: null, lastErrorCode: 'parse_error', totalFiles: 2, totalSymbols: 4, exactFiles: 2, degradedFiles: 0, pendingFiles: 0, reindexRequired: false },
      sharedEmbeddingCache: { state: 'disabled', reason: 'free text' },
    });
    const result = (await call('index_status', {})).structuredContent ?? {};
    expect(Object.keys(result).sort()).toEqual(['indexStats', 'pipelineProgress', 'sharedEmbeddingCache', 'skippedFiles', 'structuredIndex', 'vectorStats']);
    expect(result['indexStats']).toEqual({ totalFiles: 2, totalChunks: 3, lastIndexedAt: '2026-12-10T00:00:00.000Z', lastFullScanAt: null, overflowCount: 0, hasError: true });
    expect(result['vectorStats']).toEqual({ totalChunks: 3, totalFiles: 2, dimensions: 8, fragmentationRatio: 0 });
    expect(result['pipelineProgress']).toEqual({ totalFiles: 2, processedFiles: 2, status: 'idle', hasError: true });
    expect(result['structuredIndex']).toEqual({ schemaVersion: 1, targetSchemaVersion: 1, status: 'idle', totalFiles: 2, totalSymbols: 4, exactFiles: 2, degradedFiles: 0, pendingFiles: 0, reindexRequired: false, hasError: true });
    expect(result['sharedEmbeddingCache']).toEqual({ state: 'disabled' });
    expect(result['skippedFiles']).toBe(1);
  });

  it('index_status with null indexStats and no optional sections', async () => {
    base.index_status = ok({ indexStats: null, vectorStats: { totalChunks: 0, totalFiles: 0, dimensions: 8, fragmentationRatio: 0 }, skippedFiles: 0, pluginHealth: [], pipelineProgress: { totalFiles: 0, processedFiles: 0, status: 'running' } });
    const result = (await call('index_status', {})).structuredContent ?? {};
    expect(Object.keys(result).sort()).toEqual(['indexStats', 'pipelineProgress', 'skippedFiles', 'vectorStats']);
    expect(result['indexStats']).toBeNull();
    expect(result['pipelineProgress']).toEqual({ totalFiles: 0, processedFiles: 0, status: 'running', hasError: false });
  });
});

describe('output scan and limits', () => {
  it('applies lower configured limits when search count arguments are omitted', async () => {
    base.semantic_search = ok({ results: [] });
    base.hybrid_search = ok({ results: [] });
    base.grep_search = ok({ matches: [] });
    const handlers = await build({ maxTopK: 5, maxResults: 10 });

    await handlers.semantic_search({ query: 'q' });
    await handlers.hybrid_search({ query: 'q' });
    await handlers.grep_search({ pattern: 'q' });

    expect(base.semantic_search).toHaveBeenCalledWith({ query: 'q', topK: 5 }, expect.anything());
    expect(base.hybrid_search).toHaveBeenCalledWith({ query: 'q', topK: 5 }, expect.anything());
    expect(base.grep_search).toHaveBeenCalledWith({ pattern: 'q', maxResults: 10 }, expect.anything());
  });

  it('preserves explicit search counts under default remote limits', async () => {
    base.semantic_search = ok({ results: [] });
    base.hybrid_search = ok({ results: [] });
    base.grep_search = ok({ matches: [] });
    const handlers = await build();

    await handlers.semantic_search({ query: 'q', topK: 7 });
    await handlers.hybrid_search({ query: 'q', topK: 8 });
    await handlers.grep_search({ pattern: 'q', maxResults: 9 });

    expect(base.semantic_search).toHaveBeenCalledWith({ query: 'q', topK: 7 }, expect.anything());
    expect(base.hybrid_search).toHaveBeenCalledWith({ query: 'q', topK: 8 }, expect.anything());
    expect(base.grep_search).toHaveBeenCalledWith({ pattern: 'q', maxResults: 9 }, expect.anything());
  });

  it('uses existing search defaults when the remote limits are unchanged', async () => {
    base.semantic_search = ok({ results: [] });
    base.hybrid_search = ok({ results: [] });
    base.grep_search = ok({ matches: [] });
    const handlers = await build();

    await handlers.semantic_search({ query: 'q' });
    await handlers.hybrid_search({ query: 'q' });
    await handlers.grep_search({ pattern: 'q' });

    expect(base.semantic_search).toHaveBeenCalledWith({ query: 'q', topK: 20 }, expect.anything());
    expect(base.hybrid_search).toHaveBeenCalledWith({ query: 'q', topK: 20 }, expect.anything());
    expect(base.grep_search).toHaveBeenCalledWith({ pattern: 'q', maxResults: 100 }, expect.anything());
  });

  it('sensitive literal → REMOTE_INTERNAL', async () => {
    base.get_file_outline = ok({ status: 'ok', filePath: 'src/b.ts', note: '/srv/nexus-storage/metadata.db' });
    expect(codeOf(await call('get_file_outline', { filePath: 'src/b.ts' }))).toBe('REMOTE_INTERNAL');
  });

  it('detects sensitive literals containing JSON-escaped characters', async () => {
    const sensitivePath = '/srv/nexus"storage\\private';
    base.get_file_outline = ok({ status: 'ok', filePath: 'src/b.ts', note: sensitivePath });
    const result = (await build({}, undefined, [sensitivePath])).get_file_outline({ filePath: 'src/b.ts' });
    expect(codeOf(await result)).toBe('REMOTE_INTERNAL');
  });

  it('rejects sensitive literals in nested response property names', async () => {
    base.get_file_outline = ok({
      status: 'ok', filePath: 'src/b.ts', items: [{ '/srv/nexus-storage/metadata.db': true }],
    });
    expect(codeOf(await call('get_file_outline', { filePath: 'src/b.ts' }))).toBe('REMOTE_INTERNAL');
  });

  it('absolute filePath → REMOTE_INTERNAL', async () => {
    base.get_file_outline = ok({ status: 'ok', filePath: 'src/b.ts', items: [{ path: '/opt/other/file.ts' }] });
    expect(codeOf(await call('get_file_outline', { filePath: 'src/b.ts' }))).toBe('REMOTE_INTERNAL');
  });

  it('"/etc/hosts" inside source text is returned', async () => {
    base.get_symbol_source = ok({ status: 'ok', filePath: 'src/a.ts', source: 'return "/etc/hosts";', startByte: 0, endByte: 1 });
    const result = await call('get_symbol_source', { symbolId: 'symbol_v1_x' });
    expect(result.isError).toBeUndefined();
  });

  it('result larger than maxResponseBytes → REMOTE_INVALID_ARGUMENT', async () => {
    base.grep_search = ok({ matches: [{ filePath: 'src/b.ts', lineNumber: 1, lineText: 'export const b = 2;\n', submatches: [] }] });
    const result = await call('grep_search', { pattern: 'x' }, { maxResponseBytes: 50 });
    expect(codeOf(result)).toBe('REMOTE_INVALID_ARGUMENT');
    expect(JSON.stringify(result)).not.toContain('export const b');
  });
});

describe('timeouts and latch', () => {
  it('keeps the slot retained while path verification is in flight', async () => {
    base.get_context = ok({ filePath: 'src/b.ts', content: 'export const b = 2;', startLine: 1, endLine: 1 });
    const gate = createSlotGate({ maxConcurrentRequests: 1, perPrincipalConcurrency: 1 });
    const slot = gate.acquire('a') as Slot;
    let notifyVerifyStarted: () => void = () => undefined;
    const verifyStarted = new Promise<void>((resolve) => {
      notifyVerifyStarted = resolve;
    });
    let finishVerify: () => void = () => undefined;
    const verifyGate = new Promise<void>((resolve) => {
      finishVerify = resolve;
    });
    const handlers = await build({}, (boundary) => {
      const verify = boundary.verify.bind(boundary);
      vi.spyOn(boundary, 'verify').mockImplementation(async (key) => {
        notifyVerifyStarted();
        await verifyGate;
        return verify(key);
      });
    });

    const request = runWithSlot(slot, () => handlers.get_context({ filePath: 'src/b.ts' }));
    await verifyStarted;
    slot.release();
    expect(gate.acquire('b')).toBe('global_full');

    finishVerify();
    expect((await request).isError).toBeUndefined();
    expect(typeof gate.acquire('b')).toBe('object');
  });

  it('timeout returns REMOTE_UNAVAILABLE and keeps the slot retained until base settles', async () => {
    let settle: () => void = () => undefined;
    let seenSignal: AbortSignal | undefined;
    base.index_status = vi.fn<ToolHandler>((_args, extra) => {
      seenSignal = extra?.signal;
      return new Promise((resolve) => {
        settle = () => resolve(toolResult({ late: true }));
      });
    });
    const gate = createSlotGate({ maxConcurrentRequests: 1, perPrincipalConcurrency: 1 });
    const slot = gate.acquire('a') as Slot;
    const handlers = await build({ toolTimeoutMs: 20 });
    const result = await runWithSlot(slot, () => handlers.index_status({}));
    slot.release();
    expect(codeOf(result)).toBe('REMOTE_UNAVAILABLE');
    expect(seenSignal?.aborted).toBe(true);
    expect(gate.acquire('b')).toBe('global_full');
    settle();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(typeof gate.acquire('b')).toBe('object');
  });

  it('latch during an in-flight call returns REMOTE_UNAVAILABLE', async () => {
    base.grep_search = vi.fn<ToolHandler>(() => {
      latched = true;
      return Promise.resolve(toolResult({ matches: [] }));
    });
    expect(codeOf(await call('grep_search', { pattern: 'x' }))).toBe('REMOTE_UNAVAILABLE');
  });

  it('a request already latched before the call returns REMOTE_UNAVAILABLE without calling base', async () => {
    base.grep_search = ok({ matches: [] });
    latched = true;
    expect(codeOf(await call('grep_search', { pattern: 'x' }))).toBe('REMOTE_UNAVAILABLE');
    expect(base.grep_search).not.toHaveBeenCalled();
  });
});
