import { request as httpRequest } from 'node:http';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FetchLikeHandler } from '../../../../src/server/http-v2/transport.js';
import { startRemoteListener, type AuditRecord, type RemoteListenerDeps, type RemoteListenerHandle } from '../../../../src/server/remote/listener.js';
import { createSlotGate } from '../../../../src/server/remote/slots.js';
import { DEFAULT_REMOTE_LIMITS, REMOTE_TOOL_ALLOWLIST, type Authenticate, type RemotePrincipal } from '../../../../src/server/remote/types.js';
import { MCP_HEADERS } from '../../../shared/mcp-request.js';

const EXTERNAL = 'nexus-node.example.ts.net';
const TOKEN = `nxr_${'A'.repeat(43)}`;
const PRINCIPAL: RemotePrincipal = { id: 'laptop', workspaces: new Set(['markview']), tools: new Set(REMOTE_TOOL_ALLOWLIST) };
const OTHER: RemotePrincipal = { id: 'other', workspaces: new Set(['elsewhere']), tools: new Set(REMOTE_TOOL_ALLOWLIST) };

interface Sent {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: string;
}

let handle: RemoteListenerHandle | undefined;
afterEach(async () => {
  await handle?.close();
  handle = undefined;
});

const authenticate: Authenticate = (authorization) => {
  if (authorization === `Bearer ${TOKEN}`) return Promise.resolve({ ok: true, principal: PRINCIPAL });
  if (authorization === 'Bearer other') return Promise.resolve({ ok: true, principal: OTHER });
  return Promise.resolve({ ok: false });
};

const echoHandler: FetchLikeHandler = {
  fetch: async (req) =>
    new Response(JSON.stringify({ ok: true, auth: req.headers.get('authorization'), body: await req.text() }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
};

const start = async (overrides: Partial<RemoteListenerDeps> = {}) => {
  const audits: AuditRecord[] = [];
  const handlerFor = vi.fn<(principal: RemotePrincipal) => FetchLikeHandler>(() => echoHandler);
  handle = await startRemoteListener({
    port: 0,
    workspaceId: 'markview',
    externalHost: EXTERNAL,
    allowedOrigins: [],
    limits: DEFAULT_REMOTE_LIMITS,
    authenticate,
    readiness: () => ({ ready: true }),
    slots: createSlotGate(DEFAULT_REMOTE_LIMITS),
    handlerFor,
    audit: (record) => audits.push(record),
    ...overrides,
  });
  return { audits, handlerFor };
};

const send = (opts: { method?: string; path?: string; headers?: Record<string, string>; body?: string | Buffer; chunks?: Buffer[] } = {}): Promise<Sent> =>
  new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: handle?.port(),
        method: opts.method ?? 'POST',
        path: opts.path ?? '/w/markview/mcp',
        headers: { host: EXTERNAL, ...MCP_HEADERS, authorization: `Bearer ${TOKEN}`, ...opts.headers },
      },
      (res) => {
        const parts: Buffer[] = [];
        res.on('data', (chunk: Buffer) => parts.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(parts).toString('utf8') }));
      },
    );
    req.on('error', reject);
    if (opts.chunks !== undefined) {
      for (const chunk of opts.chunks) req.write(chunk);
      req.end();
    } else if ((opts.method ?? 'POST') === 'GET') {
      req.end();
    } else {
      req.end(opts.body ?? JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }));
    }
  });

const toolCallBody = (name: string): string => JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { secret: 'query-text' } } });

describe('remote listener', () => {
  it('serves health and ready without auth', async () => {
    await start();
    const health = await send({ method: 'GET', path: '/health', headers: { authorization: '' } });
    expect(health.status).toBe(200);
    expect(JSON.parse(health.body)).toEqual({ status: 'ok' });
    const ready = await send({ method: 'GET', path: '/ready', headers: { authorization: '' } });
    expect(JSON.parse(ready.body)).toEqual({ status: 'ready' });
  });

  it('ready returns 503 with reason', async () => {
    await start({ readiness: () => ({ ready: false, reason: 'INDEX_PENDING' }) });
    const ready = await send({ method: 'GET', path: '/ready' });
    expect(ready.status).toBe(503);
    expect(JSON.parse(ready.body)).toEqual({ status: 'not_ready', reason: 'INDEX_PENDING' });
  });

  it('serves an authorised MCP request and strips Authorization before the handler', async () => {
    const { handlerFor } = await start();
    const response = await send();
    expect(response.status).toBe(200);
    const body = JSON.parse(response.body) as { ok: boolean; auth: string | null; body: string };
    expect(body.ok).toBe(true);
    expect(body.auth).toBeNull();
    expect(body.body).toContain('tools/list');
    expect(handlerFor).toHaveBeenCalledWith(PRINCIPAL);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('rejects wrong Host', async () => {
    await start();
    expect((await send({ headers: { host: 'evil.example' } })).status).toBe(403);
  });

  it('accepts externalHost and externalHost:443 case-insensitively', async () => {
    await start();
    expect((await send({ headers: { host: `${EXTERNAL}:443` } })).status).toBe(200);
    expect((await send({ headers: { host: EXTERNAL.toUpperCase() } })).status).toBe(200);
    expect((await send({ headers: { host: `${EXTERNAL}:8443` } })).status).toBe(403);
  });

  it('rejects loopback Host when externalHost differs', async () => {
    await start();
    expect((await send({ headers: { host: '127.0.0.1' } })).status).toBe(403);
    expect((await send({ headers: { host: 'localhost' } })).status).toBe(403);
  });

  it('rejects non-allowlisted Origin and accepts an allowlisted one', async () => {
    await start({ allowedOrigins: ['https://ok.example'] });
    expect((await send({ headers: { origin: 'https://evil.example' } })).status).toBe(403);
    expect((await send({ headers: { origin: 'https://ok.example' } })).status).toBe(200);
  });

  it('returns 401 with WWW-Authenticate when authentication fails', async () => {
    const { handlerFor } = await start();
    for (const authorization of ['', 'Bearer wrong', 'Basic abc']) {
      const response = await send({ headers: { authorization } });
      expect(response.status).toBe(401);
      expect(response.headers['www-authenticate']).toBe('Bearer');
    }
    expect(handlerFor).not.toHaveBeenCalled();
  });

  it('returns 401 when the authenticator rejects', async () => {
    const { handlerFor } = await start({ authenticate: () => Promise.reject(new Error('verifier down')) });
    const response = await send();
    expect(response.status).toBe(401);
    expect(response.body).not.toContain('verifier');
    expect(handlerFor).not.toHaveBeenCalled();
  });

  it('unknown and unauthorised workspace ids return identical 404 responses', async () => {
    await start();
    const unknown = await send({ path: '/w/nothere/mcp' });
    const unauthorised = await send({ headers: { authorization: 'Bearer other' } });
    expect(unknown.status).toBe(404);
    expect(unauthorised.status).toBe(404);
    expect(unauthorised.body).toBe(unknown.body);
  });

  it('returns 503 when not ready', async () => {
    const { handlerFor } = await start({ readiness: () => ({ ready: false, reason: 'SOURCE_CHANGED' }) });
    expect((await send()).status).toBe(503);
    expect(handlerFor).not.toHaveBeenCalled();
  });

  it('oversized content-length → 413 before authentication', async () => {
    const auth = vi.fn(authenticate);
    await start({ authenticate: auth, limits: { ...DEFAULT_REMOTE_LIMITS, maxBodyBytes: 100 } });
    const response = await send({ body: 'x'.repeat(200) });
    expect(response.status).toBe(413);
    expect(auth).not.toHaveBeenCalled();
  });

  it('streamed body over the cap → 413', async () => {
    const { handlerFor } = await start({ limits: { ...DEFAULT_REMOTE_LIMITS, maxBodyBytes: 100 } });
    const response = await send({ headers: { 'transfer-encoding': 'chunked' }, chunks: [Buffer.alloc(60, 0x61), Buffer.alloc(60, 0x61)] });
    expect(response.status).toBe(413);
    expect(handlerFor).not.toHaveBeenCalled();
  });

  it('per-principal cap → 429', async () => {
    let unblock: () => void = () => undefined;
    const blocked = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    const slow: FetchLikeHandler = { fetch: async () => {
      await blocked;
      return new Response('{}', { status: 200 });
    } };
    await start({ slots: createSlotGate({ maxConcurrentRequests: 2, perPrincipalConcurrency: 1 }), handlerFor: () => slow });
    const first = send();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await send()).status).toBe(429);
    unblock();
    expect((await first).status).toBe(200);
  });

  it('global cap → 503', async () => {
    let unblock: () => void = () => undefined;
    const blocked = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    const slow: FetchLikeHandler = { fetch: async () => {
      await blocked;
      return new Response('{}', { status: 200 });
    } };
    await start({ slots: createSlotGate({ maxConcurrentRequests: 1, perPrincipalConcurrency: 1 }), handlerFor: () => slow });
    const first = send();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await send()).status).toBe(503);
    unblock();
    expect((await first).status).toBe(200);
    expect((await send()).status).toBe(200);
  });

  it('releases a slot when the client disconnected before response streaming starts', async () => {
    let markStarted: () => void = () => undefined;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    let releaseResponse: () => void = () => undefined;
    const waitForResponse = new Promise<void>((resolve) => { releaseResponse = resolve; });
    const slow: FetchLikeHandler = {
      fetch: async () => {
        markStarted();
        await waitForResponse;
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{}'));
            controller.close();
          },
        }));
      },
    };
    await start({
      slots: createSlotGate({ maxConcurrentRequests: 1, perPrincipalConcurrency: 1 }),
      handlerFor: () => slow,
    });

    const request = httpRequest({
      host: '127.0.0.1',
      port: handle?.port(),
      method: 'POST',
      path: '/w/markview/mcp',
      headers: { host: EXTERNAL, ...MCP_HEADERS, authorization: `Bearer ${TOKEN}` },
    });
    request.on('error', () => undefined);
    request.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }));
    await started;
    request.destroy();
    await new Promise((resolve) => setTimeout(resolve, 30));
    releaseResponse();

    await new Promise((resolve) => setTimeout(resolve, 30));
    expect((await send()).status).toBe(200);
  });

  it('405 with allow: POST, 404 unknown path, 406 bad Accept', async () => {
    await start();
    const get = await send({ method: 'GET' });
    expect(get.status).toBe(405);
    expect(get.headers['allow']).toBe('POST');
    expect((await send({ path: '/mcp' })).status).toBe(404);
    expect((await send({ path: '/w/Bad_Id/mcp' })).status).toBe(404);
    expect((await send({ headers: { accept: 'text/html' } })).status).toBe(406);
  });

  it('listens on 127.0.0.1', async () => {
    await start();
    expect(handle?.port()).toBeGreaterThan(0);
    const response = await send({ method: 'GET', path: '/health' });
    expect(response.status).toBe(200);
  });

  it('audit records contain no Authorization value or body', async () => {
    const { audits } = await start();
    await send({ body: toolCallBody('grep_search') });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ tokenId: 'laptop', workspaceId: 'markview', tool: 'grep_search', outcome: '200' });
    const text = JSON.stringify(audits);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain('query-text');
  });

  it('an arbitrary tool name is recorded as (unknown)', async () => {
    const { audits } = await start();
    await send({ body: toolCallBody('rm -rf / <script>') });
    expect(audits[0]?.tool).toBe('(unknown)');
    await send();
    expect(audits[1]?.tool).toBeNull();
  });

  it('an unknown workspace id is recorded as null', async () => {
    const { audits } = await start();
    await send({ path: '/w/nothere/mcp' });
    expect(audits[0]).toMatchObject({ workspaceId: null, outcome: '404' });
    await send({ headers: { authorization: 'Bearer wrong' } });
    expect(audits[1]).toMatchObject({ tokenId: null, workspaceId: 'markview', outcome: '401' });
  });
});
