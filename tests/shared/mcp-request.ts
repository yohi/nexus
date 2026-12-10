import { CLIENT_CAPABILITIES_META_KEY, PROTOCOL_VERSION_META_KEY } from '@modelcontextprotocol/server';

export const PROTOCOL_VERSION = '2026-07-28';

export const MCP_HEADERS = {
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
  'mcp-protocol-version': PROTOCOL_VERSION,
} as const;

export const modernParams = (params: Record<string, unknown> = {}): Record<string, unknown> => ({
  ...params,
  _meta: { [PROTOCOL_VERSION_META_KEY]: PROTOCOL_VERSION, [CLIENT_CAPABILITIES_META_KEY]: {} },
});

export interface JsonRpcRequest {
  readonly jsonrpc: '2.0';
  readonly id: number;
  readonly method: string;
  readonly params: Record<string, unknown>;
}

/** Headers required by the 2026-07-28 protocol for a given JSON-RPC body. */
export const mcpHeadersFor = (body: JsonRpcRequest, extra: Record<string, string> = {}): Headers => {
  const headers = new Headers({ ...MCP_HEADERS, ...extra });
  headers.set('mcp-method', body.method);
  const toolName = body.params['name'];
  if (body.method === 'tools/call' && typeof toolName === 'string') headers.set('mcp-name', toolName);
  return headers;
};

export const mcpPost = (url: string, body: JsonRpcRequest, extra: Record<string, string> = {}): Request =>
  new Request(url, { method: 'POST', headers: mcpHeadersFor(body, extra), body: JSON.stringify(body) });

export const toolCall = (name: string, args: Record<string, unknown>, id = 1): JsonRpcRequest => ({
  jsonrpc: '2.0',
  id,
  method: 'tools/call',
  params: modernParams({ name, arguments: args }),
});

export const toolsList = (id = 1): JsonRpcRequest => ({ jsonrpc: '2.0', id, method: 'tools/list', params: modernParams() });

export const readJsonRpc = async (response: Response): Promise<Record<string, unknown>> => {
  const text = await response.text();
  const dataLines = text.split('\n').filter((line) => line.startsWith('data:'));
  const payload = dataLines.length === 0 ? text : (dataLines.at(-1) ?? '').slice(5).trim();
  return JSON.parse(payload) as Record<string, unknown>;
};
