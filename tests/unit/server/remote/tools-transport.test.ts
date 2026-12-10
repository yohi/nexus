import os from 'node:os';
import { rm } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createV2McpHandler } from '../../../../src/server/http-v2/server-factory.js';
import { loadApprovedTree } from '../../../../src/server/remote/git.js';
import { createSourceBoundary } from '../../../../src/server/remote/source-boundary.js';
import { createRemoteToolHandlers, remoteErrorResult } from '../../../../src/server/remote/tools.js';
import { DEFAULT_REMOTE_LIMITS, REMOTE_TOOL_ALLOWLIST } from '../../../../src/server/remote/types.js';
import type { ToolName } from '../../../../src/server/tools/registry/definitions.js';
import { toolResult } from '../../../../src/server/tools/tool-support.js';
import type { ToolHandler } from '../../../../src/server/tools/types.js';
import { mcpPost, readJsonRpc, toolCall } from '../../../shared/mcp-request.js';
import { createRepo } from './git-fixture.js';

const URL = 'http://127.0.0.1:9200/mcp';
const STORAGE = '/srv/nexus-storage-transport';
let root: string;

beforeEach(async () => {
  root = (await createRepo({ 'src/a.ts': 'export const a = 1;\n' })).root;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

const createHandler = async (
  maxResponseBytes = DEFAULT_REMOTE_LIMITS.maxResponseBytes,
  limits = { topK: DEFAULT_REMOTE_LIMITS.maxTopK, maxResults: DEFAULT_REMOTE_LIMITS.maxResults },
  onToolCall: (name: string, args: unknown) => void = () => undefined,
) => {
  const boundary = await createSourceBoundary({ root, approvedTree: await loadApprovedTree(root, 'HEAD'), onMismatch: () => undefined });
  const base = Object.fromEntries(REMOTE_TOOL_ALLOWLIST.map((name) => [
    name,
    (args: unknown) => {
      onToolCall(name, args);
      return Promise.resolve(name === 'grep_search'
        ? toolResult({ matches: [{ filePath: 'src/a.ts', lineNumber: 1, lineText: 'export const a = 1;\n', submatches: [] }] })
        : toolResult({ results: [] }));
    },
  ])) as unknown as Record<ToolName, ToolHandler>;
  const handlers = createRemoteToolHandlers({
    base,
    boundary,
    limits: {
      ...DEFAULT_REMOTE_LIMITS,
      maxResponseBytes,
      maxTopK: limits.topK,
      maxResults: limits.maxResults,
    },
    sensitiveLiterals: [root, STORAGE, os.homedir()],
    isLatched: () => false,
    latch: () => undefined,
  });
  return createV2McpHandler({
    handlers: handlers as unknown as Record<ToolName, ToolHandler>,
    limits,
    registration: {
      toolNames: [...REMOTE_TOOL_ALLOWLIST],
      resultMapper: (result) => result,
      argumentErrorResult: () => remoteErrorResult('REMOTE_INVALID_ARGUMENT'),
    },
  });
};

const callTool = async (handler: Awaited<ReturnType<typeof createHandler>>, name: string, args: Record<string, unknown>) =>
  readJsonRpc(await handler.fetch(mcpPost(URL, toolCall(name, args))));

const codeIn = (body: Record<string, unknown>): unknown =>
  (body['result'] as { structuredContent?: Record<string, unknown> }).structuredContent?.['code'];

describe('remote tools through the v2 adapter', () => {
  it('passes configured limits for omitted search counts through the transport', async () => {
    const received: Array<{ name: string; args: unknown }> = [];
    const handler = await createHandler(
      DEFAULT_REMOTE_LIMITS.maxResponseBytes,
      { topK: 5, maxResults: 10 },
      (name, args) => received.push({ name, args }),
    );

    await callTool(handler, 'semantic_search', { query: 'q' });
    await callTool(handler, 'hybrid_search', { query: 'q' });
    await callTool(handler, 'grep_search', { pattern: 'q' });

    expect(received).toEqual([
      { name: 'semantic_search', args: { query: 'q', topK: 5 } },
      { name: 'hybrid_search', args: { query: 'q', topK: 5 } },
      { name: 'grep_search', args: { pattern: 'q', maxResults: 10 } },
    ]);
  });

  it('rejects explicit search counts above configured limits before invoking base handlers', async () => {
    const received: string[] = [];
    const handler = await createHandler(
      DEFAULT_REMOTE_LIMITS.maxResponseBytes,
      { topK: 5, maxResults: 10 },
      (name) => received.push(name),
    );

    for (const [name, args] of [
      ['semantic_search', { query: 'q', topK: 6 }],
      ['hybrid_search', { query: 'q', topK: 6 }],
      ['grep_search', { pattern: 'q', maxResults: 11 }],
    ] as const) {
      const text = JSON.stringify(await callTool(handler, name, args));
      expect(text).toMatch(/validation|Invalid|invalid/);
    }
    expect(received).toEqual([]);
  });

  it('REMOTE_NOT_FOUND survives the complete adapter', async () => {
    const body = await callTool(await createHandler(), 'get_context', { filePath: '.env' });
    expect(codeIn(body)).toBe('REMOTE_NOT_FOUND');
    expect(JSON.stringify(body)).not.toContain('NEXUS_');
  });

  it('REMOTE_INVALID_ARGUMENT survives the complete adapter', async () => {
    const body = await callTool(await createHandler(10), 'grep_search', { pattern: 'a' });
    expect(codeIn(body)).toBe('REMOTE_INVALID_ARGUMENT');
  });

  it('SDK schema validation errors contain no workspace root, storage root or HOME', async () => {
    const handler = await createHandler();
    for (const [name, args] of [
      ['get_context', { filePath: 42 }],
      ['get_context', { filePath: 'src/a.ts', startLine: 0 }],
      ['semantic_search', { query: 'q', topK: 51 }],
    ] as const) {
      const text = JSON.stringify(await callTool(handler, name, args));
      expect(text).toMatch(/validation|Invalid|invalid/);
      for (const literal of [root, STORAGE, os.homedir()]) expect(text).not.toContain(literal);
    }
  });
});
