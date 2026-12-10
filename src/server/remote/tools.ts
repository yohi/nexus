import path from 'node:path';

import { classifyErrorMessage, type NexusErrorCode } from '../errors.js';
import type { ToolName } from '../tools/registry/definitions.js';
import { toolResult } from '../tools/tool-support.js';
import type { NexusToolCallResult, ToolHandler, ToolHandlerExtras } from '../tools/types.js';
import { currentSlot } from './slots.js';
import type { SourceBoundary } from './source-boundary.js';
import {
  REMOTE_ERROR_MESSAGES,
  REMOTE_TOOL_ALLOWLIST,
  type RemoteErrorCode,
  type RemoteLimits,
  type RemoteToolName,
} from './types.js';

export function remoteErrorResult(code: RemoteErrorCode): NexusToolCallResult {
  const message = REMOTE_ERROR_MESSAGES[code];
  return {
    content: [{ type: 'text', text: `Error: ${message}` }],
    isError: true,
    structuredContent: { error: true, code, message },
  };
}

export interface RemoteToolHandlerOptions {
  readonly base: Record<ToolName, ToolHandler>;
  readonly boundary: SourceBoundary;
  readonly limits: RemoteLimits;
  /** Workspace root, storage root and HOME: any of them in a serialised result rejects it. */
  readonly sensitiveLiterals: readonly string[];
  readonly isLatched: () => boolean;
  readonly latch: (reason: 'SOURCE_MISMATCH' | 'INDEX_MISMATCH') => void;
}

type Json = Record<string, unknown>;
type Projection = Json | RemoteErrorCode;

const PATH_TOOLS: ReadonlySet<RemoteToolName> = new Set(['get_context', 'get_file_outline']);
const SOURCE_TEXT_KEYS: ReadonlySet<string> = new Set(['source', 'text', 'content']);
const DEFAULT_SEARCH_TOP_K = 20;
const DEFAULT_GREP_MAX_RESULTS = 100;

/** Base error code → remote code (design §6.6). */
const mapBaseError = (code: NexusErrorCode): RemoteErrorCode => {
  switch (code) {
    case 'NEXUS_INVALID_ARGUMENT':
      return 'REMOTE_INVALID_ARGUMENT';
    case 'NEXUS_CONTENT_NOT_FOUND':
    case 'NEXUS_ACCESS_DENIED':
      return 'REMOTE_NOT_FOUND';
    case 'NEXUS_STORAGE_UNAVAILABLE':
    case 'NEXUS_INDEXING_IN_PROGRESS':
    case 'NEXUS_REQUEST_CANCELLED':
      return 'REMOTE_UNAVAILABLE';
    default:
      return 'REMOTE_INTERNAL';
  }
};

const isRecord = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) ? value : undefined;
const pick = (source: Json, keys: readonly string[]): Json => {
  const out: Json = {};
  for (const key of keys) if (source[key] !== undefined) out[key] = source[key];
  return out;
};

/** Lines `start..end` (1-based, inclusive) joined as get_context and hybrid snippets build them. */
const sliceLines = (lines: readonly string[], start: number, end: number): string | null =>
  start >= 1 && end >= start ? lines.slice(start - 1, end).join('\n') : null;

/**
 * Index-derived chunk text must come from the approved lines in its range. Chunkers trim declarations and join
 * import statements, so each non-empty trimmed chunk line must occur, in order, within the range's lines.
 */
const chunkMatchesLines = (lines: readonly string[], content: string, start: number, end: number): boolean => {
  if (start < 1 || end < start || start > lines.length) return false;
  const range = lines.slice(start - 1, end);
  let index = 0;
  for (const wanted of content.split('\n').map((line) => line.trim()).filter((line) => line.length > 0)) {
    while (index < range.length && !(range[index] ?? '').includes(wanted)) index += 1;
    if (index >= range.length) return false;
    index += 1;
  }
  return true;
};

type BaseOutcome = { readonly kind: 'result'; readonly result: NexusToolCallResult } | { readonly kind: 'thrown' } | { readonly kind: 'timeout' };

export function createRemoteToolHandlers(opts: RemoteToolHandlerOptions): Record<RemoteToolName, ToolHandler> {
  const { boundary, limits } = opts;

  /** Path eligibility + source verification for one result path. null drops the item. */
  const eligibleKey = async (filePath: unknown): Promise<string | null> => {
    if (typeof filePath !== 'string') return null;
    const key = boundary.normalize(filePath);
    if (key === null) return null;
    return (await boundary.verify(key)) === 'ok' ? key : null;
  };

  const invokeBase = async (name: RemoteToolName, args: unknown, extra?: ToolHandlerExtras): Promise<BaseOutcome> => {
    const slot = currentSlot();
    slot?.retain();
    const timeoutSignal = AbortSignal.timeout(limits.toolTimeoutMs);
    const signal = extra?.signal === undefined ? timeoutSignal : AbortSignal.any([extra.signal, timeoutSignal]);
    // The executor turns a synchronous throw from the base handler into a rejection.
    const pending = new Promise<NexusToolCallResult>((resolve) => {
      resolve(opts.base[name](args, { signal }));
    });
    const settled = pending
      .then((result): BaseOutcome => ({ kind: 'result', result }), (): BaseOutcome => ({ kind: 'thrown' }))
      .finally(() => slot?.release());
    let onAbort: (() => void) | undefined;
    const aborted = new Promise<BaseOutcome>((resolve) => {
      onAbort = () => resolve({ kind: 'timeout' });
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      return await Promise.race([settled, aborted]);
    } finally {
      if (onAbort !== undefined) signal.removeEventListener('abort', onAbort);
    }
  };

  // ---- search tools -------------------------------------------------------------------------------------------

  const projectChunk = (chunk: Json, key: string): Json => ({
    ...pick(chunk, ['content', 'language', 'symbolName', 'symbolKind', 'startLine', 'endLine', 'symbolId']),
    filePath: key,
  });

  /** One semantic/hybrid result item; null drops it (latching when the text disagrees with the approved source). */
  const projectSearchItem = async (item: unknown): Promise<Json | null> => {
    if (!isRecord(item) || !isRecord(item.chunk)) return null;
    const chunk = item.chunk;
    const key = await eligibleKey(chunk.filePath);
    if (key === null) return null;
    const lines = await boundary.verifiedLines(key);
    const start = num(chunk.startLine);
    const end = num(chunk.endLine);
    if (lines === null || start === undefined || end === undefined || typeof chunk.content !== 'string') return null;
    if (!chunkMatchesLines(lines, chunk.content, start, end)) {
      opts.latch(item.source === 'grep' ? 'SOURCE_MISMATCH' : 'INDEX_MISMATCH');
      return null;
    }
    if (item.snippet !== undefined) {
      const snippetStart = num(item.snippetStartLine);
      const snippetEnd = num(item.snippetEndLine);
      const expected = snippetStart === undefined || snippetEnd === undefined ? null : sliceLines(lines, snippetStart, snippetEnd);
      if (typeof item.snippet !== 'string' || expected === null || item.snippet !== expected) {
        opts.latch('SOURCE_MISMATCH');
        return null;
      }
    }
    return {
      ...pick(item, ['score', 'source', 'rank', 'reciprocalRankScore', 'snippet', 'snippetStartLine', 'snippetEndLine']),
      chunk: projectChunk(chunk, key),
    };
  };

  const projectResults = async (raw: unknown): Promise<Json[] | null> => {
    if (!Array.isArray(raw)) return null;
    const out: Json[] = [];
    for (const item of raw as unknown[]) {
      const projected = await projectSearchItem(item);
      if (projected !== null) out.push(projected);
    }
    return out;
  };

  const projectGrepMatch = async (match: unknown): Promise<Json | null> => {
    if (!isRecord(match) || typeof match.lineText !== 'string') return null;
    const key = await eligibleKey(match.filePath);
    const lineNumber = num(match.lineNumber);
    if (key === null || lineNumber === undefined) return null;
    const lines = await boundary.verifiedLines(key);
    if (lines === null) return null;
    const text = match.lineText.endsWith('\n') ? match.lineText.slice(0, -1) : match.lineText;
    if (lines[lineNumber - 1] !== text) {
      opts.latch('SOURCE_MISMATCH');
      return null;
    }
    return { filePath: key, lineNumber, lineText: match.lineText, submatches: Array.isArray(match.submatches) ? match.submatches : [] };
  };

  // ---- structured tools ---------------------------------------------------------------------------------------

  /** Every nested filePath must be eligible and verified; every source-text field must come from that file. */
  const verifyStructured = async (content: Json): Promise<RemoteErrorCode | null> => {
    const files = new Set<string>();
    const texts: Array<{ readonly file: string | undefined; readonly text: string }> = [];
    const walk = (node: unknown, file: string | undefined): void => {
      if (Array.isArray(node)) {
        for (const child of node as unknown[]) walk(child, file);
        return;
      }
      if (!isRecord(node)) return;
      let current = file;
      if (typeof node.filePath === 'string') {
        current = node.filePath;
        files.add(current);
      }
      for (const [key, value] of Object.entries(node)) {
        if (SOURCE_TEXT_KEYS.has(key) && typeof value === 'string') texts.push({ file: current, text: value });
        else if (key !== 'filePath') walk(value, current);
      }
    };
    walk(content, undefined);
    for (const file of files) {
      const key = boundary.normalize(file);
      if (key === null) return 'REMOTE_NOT_FOUND';
      if ((await boundary.verify(key)) !== 'ok') return 'REMOTE_UNAVAILABLE';
    }
    for (const { file, text } of texts) {
      const bytes = file === undefined ? null : await boundary.verifiedBytes(file);
      if (bytes === null) return 'REMOTE_INTERNAL';
      if (!bytes.toString('utf8').includes(text)) {
        opts.latch('SOURCE_MISMATCH');
        return 'REMOTE_UNAVAILABLE';
      }
    }
    return null;
  };

  /** get_symbol_context `context` = imports joined by '\n', a blank line, then the symbol source (tokenizer.ts). */
  const verifySymbolContext = async (content: Json): Promise<RemoteErrorCode | null> => {
    if (typeof content.context !== 'string') return null;
    const bytes = typeof content.filePath === 'string' ? await boundary.verifiedBytes(content.filePath) : null;
    if (bytes === null) return 'REMOTE_NOT_FOUND';
    const imports = Array.isArray(content.imports) ? (content.imports as unknown[]) : [];
    const slices: string[] = [];
    for (const item of imports) {
      const start = isRecord(item) ? num(item.startByte) : undefined;
      const end = isRecord(item) ? num(item.endByte) : undefined;
      if (start === undefined || end === undefined || start < 0 || end > bytes.length || start >= end) {
        opts.latch('SOURCE_MISMATCH');
        return 'REMOTE_UNAVAILABLE';
      }
      slices.push(bytes.subarray(start, end).toString('utf8'));
    }
    const prefix = slices.length > 0 ? `${slices.join('\n')}\n\n` : '';
    const symbolSource = content.context.startsWith(prefix) ? content.context.slice(prefix.length) : null;
    if (symbolSource === null || !bytes.toString('utf8').includes(symbolSource)) {
      opts.latch('SOURCE_MISMATCH');
      return 'REMOTE_UNAVAILABLE';
    }
    return null;
  };

  // ---- per-tool projections -----------------------------------------------------------------------------------

  const projections: Record<RemoteToolName, (content: Json, args: Json) => Promise<Projection>> = {
    async semantic_search(content) {
      const results = await projectResults(content.results);
      return results === null ? 'REMOTE_INTERNAL' : { results };
    },
    async hybrid_search(content) {
      const results = await projectResults(content.results);
      return results === null ? 'REMOTE_INTERNAL' : { ...pick(content, ['query', 'tookMs']), results };
    },
    async grep_search(content) {
      if (!Array.isArray(content.matches)) return 'REMOTE_INTERNAL';
      const matches: Json[] = [];
      for (const match of content.matches as unknown[]) {
        const projected = await projectGrepMatch(match);
        if (projected !== null) matches.push(projected);
      }
      return { matches };
    },
    async get_context(content, args) {
      const key = args.filePath as string;
      const lines = await boundary.verifiedLines(key);
      if (lines === null) return 'REMOTE_UNAVAILABLE';
      if (content.mode === 'deferred') {
        const start = num(content.previewStartLine);
        const end = num(content.previewEndLine);
        const expected = start === undefined || end === undefined ? null : sliceLines(lines, start, end);
        if (expected === null || content.summary !== expected || content.totalLines !== lines.length) {
          opts.latch('SOURCE_MISMATCH');
          return 'REMOTE_UNAVAILABLE';
        }
        return { ...pick(content, ['mode', 'totalLines', 'summary', 'previewStartLine', 'previewEndLine', 'hint']), filePath: key };
      }
      const start = num(content.startLine);
      const end = num(content.endLine);
      const expected = start === undefined || end === undefined ? null : sliceLines(lines, start, end);
      if (expected === null || content.content !== expected) {
        opts.latch('SOURCE_MISMATCH');
        return 'REMOTE_UNAVAILABLE';
      }
      return { ...pick(content, ['content', 'startLine', 'endLine', 'startByte', 'endByte']), filePath: key };
    },
    async get_file_outline(content) {
      return (await verifyStructured(content)) ?? content;
    },
    async get_symbol_source(content) {
      return (await verifyStructured(content)) ?? content;
    },
    async get_symbol_context(content) {
      return (await verifyStructured(content)) ?? (await verifySymbolContext(content)) ?? content;
    },
    index_status(content) {
      return Promise.resolve(projectIndexStatus(content));
    },
  };

  /** Output scan (design §6.6): sensitive literals or absolute filePath/path anywhere → REMOTE_INTERNAL. */
  const hasAbsolutePathField = (node: unknown): boolean => {
    if (Array.isArray(node)) return (node as unknown[]).some(hasAbsolutePathField);
    if (!isRecord(node)) return false;
    return Object.entries(node).some(([key, value]) =>
      (key === 'filePath' || key === 'path') && typeof value === 'string' ? path.isAbsolute(value) : hasAbsolutePathField(value),
    );
  };
  const literals = opts.sensitiveLiterals.filter((literal) => literal.length > 0);
  const hasSensitiveLiteral = (node: unknown): boolean => {
    if (typeof node === 'string') return literals.some((literal) => node.includes(literal));
    if (Array.isArray(node)) return node.some(hasSensitiveLiteral);
    if (!isRecord(node)) return false;
    return Object.entries(node).some(([key, value]) => hasSensitiveLiteral(key) || hasSensitiveLiteral(value));
  };

  const handle = async (name: RemoteToolName, rawArgs: unknown, extra?: ToolHandlerExtras): Promise<NexusToolCallResult> => {
    const slot = currentSlot();
    slot?.retain();
    try {
      if (opts.isLatched()) return remoteErrorResult('REMOTE_UNAVAILABLE');
      let args: Json = isRecord(rawArgs) ? rawArgs : {};
      if ((name === 'semantic_search' || name === 'hybrid_search') && args.topK === undefined) {
        args = { ...args, topK: Math.min(DEFAULT_SEARCH_TOP_K, limits.maxTopK) };
      } else if (name === 'grep_search' && args.maxResults === undefined) {
        args = { ...args, maxResults: Math.min(DEFAULT_GREP_MAX_RESULTS, limits.maxResults) };
      }
      if (PATH_TOOLS.has(name)) {
        const key = typeof args.filePath === 'string' ? boundary.normalize(args.filePath) : null;
        if (key === null) return remoteErrorResult('REMOTE_NOT_FOUND');
        if ((await boundary.verify(key)) !== 'ok') return remoteErrorResult('REMOTE_UNAVAILABLE');
        args = { ...args, filePath: key };
      }

      const outcome = await invokeBase(name, args, extra);
      if (outcome.kind === 'timeout') return remoteErrorResult('REMOTE_UNAVAILABLE');
      if (outcome.kind === 'thrown') return remoteErrorResult('REMOTE_INTERNAL');
      const { result } = outcome;
      const content = result.structuredContent;
      if (result.isError === true) {
        const message = content?.['message'];
        return remoteErrorResult(mapBaseError(typeof message === 'string' ? classifyErrorMessage(message) : 'NEXUS_INTERNAL_ERROR'));
      }
      if (content === undefined) return remoteErrorResult('REMOTE_INTERNAL');

      let projected: Projection;
      try {
        projected = await projections[name](content, args);
      } catch {
        return remoteErrorResult('REMOTE_INTERNAL');
      }
      if (typeof projected === 'string') return remoteErrorResult(projected);

      if (hasSensitiveLiteral(projected) || hasAbsolutePathField(projected)) {
        return remoteErrorResult('REMOTE_INTERNAL');
      }
      if (opts.isLatched()) return remoteErrorResult('REMOTE_UNAVAILABLE');
      const final = toolResult(projected);
      if (final.isError === true) return remoteErrorResult('REMOTE_INTERNAL');
      if (Buffer.byteLength(JSON.stringify(final), 'utf8') > limits.maxResponseBytes) {
        return remoteErrorResult('REMOTE_INVALID_ARGUMENT');
      }
      return final;
    } finally {
      slot?.release();
    }
  };

  return Object.fromEntries(
    REMOTE_TOOL_ALLOWLIST.map((name) => [name, (args: unknown, extra?: ToolHandlerExtras) => handle(name, args, extra)]),
  ) as Record<RemoteToolName, ToolHandler>;
}

/** Remote `index_status` (design §6.4): counts, enum states, timestamps and booleans only. */
function projectIndexStatus(content: Json): Json {
  const out: Json = {};
  const stats = content.indexStats;
  out.indexStats = isRecord(stats)
    ? { ...pick(stats, ['totalFiles', 'totalChunks', 'lastIndexedAt', 'lastFullScanAt', 'overflowCount']), hasError: stats.lastError !== null && stats.lastError !== undefined }
    : null;
  if (isRecord(content.vectorStats)) {
    out.vectorStats = pick(content.vectorStats, ['totalChunks', 'totalFiles', 'dimensions', 'fragmentationRatio']);
  }
  if (typeof content.skippedFiles === 'number') out.skippedFiles = content.skippedFiles;
  if (isRecord(content.pipelineProgress)) {
    const progress = content.pipelineProgress;
    out.pipelineProgress = {
      ...pick(progress, ['totalFiles', 'processedFiles', 'status']),
      hasError: typeof progress.lastError === 'string' && progress.lastError.length > 0,
    };
  }
  if (isRecord(content.structuredIndex)) {
    const structured = content.structuredIndex;
    out.structuredIndex = {
      ...pick(structured, ['schemaVersion', 'targetSchemaVersion', 'status', 'totalFiles', 'totalSymbols', 'exactFiles', 'degradedFiles', 'pendingFiles', 'reindexRequired']),
      hasError: structured.lastErrorCode !== null && structured.lastErrorCode !== undefined,
    };
  }
  if (isRecord(content.sharedEmbeddingCache)) out.sharedEmbeddingCache = pick(content.sharedEmbeddingCache, ['state']);
  return out;
}
