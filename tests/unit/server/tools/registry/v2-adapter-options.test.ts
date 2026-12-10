import type { McpServer } from '@modelcontextprotocol/server';
import { describe, expect, it, vi } from 'vitest';

import { createV2McpHandler } from '../../../../../src/server/http-v2/server-factory.js';
import { registerV2Tools } from '../../../../../src/server/tools/registry/adapters/v2-adapter.js';
import { TOOL_DEFINITIONS, type ToolName } from '../../../../../src/server/tools/registry/definitions.js';
import { errorResult, toolResult } from '../../../../../src/server/tools/tool-support.js';
import type { NexusToolCallResult, ToolHandler } from '../../../../../src/server/tools/types.js';
import { mcpPost, readJsonRpc, toolCall, toolsList } from '../../../../shared/mcp-request.js';

const URL = 'http://127.0.0.1:9200/mcp';
const LIMITS = { topK: 100, maxResults: 1000 };

const handlersWith = (impl: ToolHandler): Record<ToolName, ToolHandler> =>
  Object.fromEntries(TOOL_DEFINITIONS.map((d) => [d.name, impl])) as Record<ToolName, ToolHandler>;

const structured = async (response: Response): Promise<Record<string, unknown>> => {
  const body = await readJsonRpc(response);
  return (body['result'] as { structuredContent: Record<string, unknown> }).structuredContent;
};

describe('registerV2Tools options', () => {
  it('registers only toolNames and requires only their handlers', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const handler = createV2McpHandler({
      handlers: { grep_search: () => Promise.resolve(toolResult({ matches: [] })) } as unknown as Record<ToolName, ToolHandler>,
      limits: LIMITS,
      registration: { toolNames: ['grep_search'] },
    });
    const body = await readJsonRpc(await handler.fetch(mcpPost(URL, toolsList())));
    expect((body['result'] as { tools: Array<{ name: string }> }).tools.map((t) => t.name)).toEqual(['grep_search']);
  });

  it('default registration and withErrorCode unchanged', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const handler = createV2McpHandler({
      handlers: handlersWith(() => Promise.resolve(errorResult(new Error('ENOENT: no such file')))),
      limits: LIMITS,
    });
    const list = await readJsonRpc(await handler.fetch(mcpPost(URL, toolsList())));
    expect((list['result'] as { tools: unknown[] }).tools).toHaveLength(12);
    const result = await structured(await handler.fetch(mcpPost(URL, toolCall('index_status', {}))));
    expect(result['code']).toBe('NEXUS_CONTENT_NOT_FOUND');
  });

  it('resultMapper replaces withErrorCode', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const mapper = (result: NexusToolCallResult): NexusToolCallResult => ({
      ...result,
      structuredContent: { mapped: true },
    });
    const handler = createV2McpHandler({
      handlers: handlersWith(() => Promise.resolve(errorResult(new Error('ENOENT')))),
      limits: LIMITS,
      registration: { resultMapper: mapper },
    });
    const result = await structured(await handler.fetch(mcpPost(URL, toolCall('index_status', {}))));
    expect(result).toEqual({ mapped: true });
  });

  it('argumentErrorResult is returned for invalid arguments', async () => {
    type Callback = (args: unknown, extra: { mcpReq: { signal: AbortSignal } }) => Promise<NexusToolCallResult>;
    const callbacks = new Map<string, Callback>();
    const fakeServer = {
      registerTool: (name: string, _config: unknown, cb: Callback) => {
        callbacks.set(name, cb);
      },
    } as unknown as McpServer;
    const base = vi.fn<ToolHandler>(() => Promise.resolve(toolResult({})));
    const invalid: NexusToolCallResult = { content: [{ type: 'text', text: 'Error: Invalid request.' }], isError: true, structuredContent: { error: true, code: 'X_INVALID' } };
    registerV2Tools(fakeServer, handlersWith(base), LIMITS, { argumentErrorResult: () => invalid });
    const extra = { mcpReq: { signal: new AbortController().signal } };
    await expect(callbacks.get('get_context')?.({ filePath: 'a', startLine: 0 }, extra)).resolves.toEqual(invalid);
    expect(base).not.toHaveBeenCalled();

    const strict = new Map<string, Callback>();
    registerV2Tools({ registerTool: (n: string, _c: unknown, cb: Callback) => strict.set(n, cb) } as unknown as McpServer, handlersWith(base), LIMITS);
    await expect(strict.get('get_context')?.({ filePath: 'a', startLine: 0 }, extra)).rejects.toThrow();
  });
});
