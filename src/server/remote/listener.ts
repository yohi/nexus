import { createServer, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import { performance } from 'node:perf_hooks';

import { resolveLoopbackHost } from '../../config/index.js';
import { applySecurityHeaders, validateMcpAcceptHeader } from '../http-v2/headers.js';
import type { FetchLikeHandler } from '../http-v2/transport.js';
import { runWithSlot, type Slot, type SlotGate } from './slots.js';
import {
  isRemoteToolName,
  type Authenticate,
  type AuthResult,
  type ReadinessReason,
  type RemoteLimits,
  type RemotePrincipal,
  type RemoteToolName,
} from './types.js';

/** One record per MCP-route request (design §6.6). No arguments, query text, snippets, paths, tokens or headers. */
export interface AuditRecord {
  readonly at: string;
  readonly tokenId: string | null;
  readonly workspaceId: string | null;
  readonly tool: RemoteToolName | '(unknown)' | null;
  readonly outcome: string;
  readonly durationMs: number;
}

export interface RemoteListenerDeps {
  readonly port: number;
  readonly workspaceId: string;
  readonly externalHost: string;
  readonly allowedOrigins: readonly string[];
  readonly limits: RemoteLimits;
  readonly authenticate: Authenticate;
  readonly readiness: () => { readonly ready: true } | { readonly ready: false; readonly reason: ReadinessReason };
  readonly slots: SlotGate;
  readonly handlerFor: (principal: RemotePrincipal) => FetchLikeHandler;
  readonly audit: (record: AuditRecord) => void;
}

export interface RemoteListenerHandle {
  port(): number;
  close(): Promise<void>;
}

const MCP_PATH = /^\/w\/([a-z0-9][a-z0-9-]{0,62})\/mcp$/;
const MAX_HEADER_SIZE = 16_384;
/** Request headers never forwarded to the MCP handler. */
const DROPPED_HEADERS: ReadonlySet<string> = new Set(['authorization', 'cookie', 'proxy-authorization', 'host', 'connection', 'content-length', 'transfer-encoding']);

const sendJson = (res: ServerResponse, status: number, body: Record<string, unknown>, headers: Record<string, string> = {}): void => {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
};

type BodyOutcome = { readonly kind: 'ok'; readonly body: Buffer } | { readonly kind: 'too_large' } | { readonly kind: 'error' };

/** Reads the request body, stopping as soon as it exceeds the cap. */
const readBody = (req: IncomingMessage, maxBytes: number): Promise<BodyOutcome> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const finish = (outcome: BodyOutcome): void => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };
    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        finish({ kind: 'too_large' });
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => finish({ kind: 'ok', body: Buffer.concat(chunks) }));
    req.on('error', () => finish({ kind: 'error' }));
    req.on('aborted', () => finish({ kind: 'error' }));
  });

/** Audit tool name: an allowlisted name, '(unknown)' for any other value, null when no tools/call is present. */
const auditToolName = (body: Buffer): RemoteToolName | '(unknown)' | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString('utf8'));
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const message = parsed as { method?: unknown; params?: unknown };
  if (message.method !== 'tools/call') return null;
  const name = (message.params as { name?: unknown } | null | undefined)?.name;
  return isRemoteToolName(name) ? name : '(unknown)';
};

const forwardedHeaders = (headers: IncomingHttpHeaders): Headers => {
  const out = new Headers();
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined || DROPPED_HEADERS.has(name)) continue;
    out.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  return out;
};

/** Streams a web Response to the node response; resolves true when fully written, false if the client went away. */
const writeResponse = async (res: ServerResponse, response: Response): Promise<boolean> => {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => {
    if (name !== 'set-cookie') res.setHeader(name, value);
  });
  if (response.body === null) {
    res.end();
    return true;
  }
  const reader: ReadableStreamDefaultReader<Uint8Array> = response.body.getReader();
  let closed = false;
  const onClose = (): void => {
    closed = true;
    reader.cancel().catch(() => undefined);
  };
  res.once('close', onClose);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done || closed) break;
      if (res.destroyed) {
        await reader.cancel().catch(() => undefined);
        return false;
      }
      if (!res.write(value)) {
        await new Promise<void>((resolve) => {
          const resume = (): void => {
            res.off('drain', resume);
            res.off('close', resume);
            resolve();
          };
          res.once('drain', resume);
          res.once('close', resume);
          if (closed || res.destroyed) resume();
        });
        if (closed || res.destroyed) {
          await reader.cancel().catch(() => undefined);
          return false;
        }
      }
    }
    if (closed) return false;
    res.end();
    return true;
  } catch {
    res.destroy();
    return false;
  } finally {
    res.off('close', onClose);
  }
};

export async function startRemoteListener(deps: RemoteListenerDeps): Promise<RemoteListenerHandle> {
  const host = await resolveLoopbackHost('127.0.0.1', 'remote MCP listener host');
  const externalHost = deps.externalHost.toLowerCase();
  const allowedHosts = new Set([externalHost, `${externalHost}:443`]);
  const allowedOrigins = new Set(deps.allowedOrigins);

  const handleMcp = async (req: IncomingMessage, res: ServerResponse, pathId: string): Promise<void> => {
    const started = performance.now();
    let tokenId: string | null = null;
    let tool: AuditRecord['tool'] = null;
    let audited = false;
    const workspaceId = pathId === deps.workspaceId ? deps.workspaceId : null;
    const audit = (outcome: string): void => {
      if (audited) return;
      audited = true;
      try {
        deps.audit({ at: new Date().toISOString(), tokenId, workspaceId, tool, outcome, durationMs: Math.round(performance.now() - started) });
      } catch {
        // Auditing must never break request handling.
      }
    };
    let bodyConsumed = false;
    const reply = (status: number, body: Record<string, unknown>, headers: Record<string, string> = {}): void => {
      // Discard an unread body so a keep-alive connection stays usable; 413 closes the connection instead.
      if (!bodyConsumed && status !== 413) req.resume();
      sendJson(res, status, body, headers);
      audit(String(status));
    };

    if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' }, { Allow: 'POST' });
    const hostHeader = req.headers.host?.toLowerCase();
    if (hostHeader === undefined || !allowedHosts.has(hostHeader)) return reply(403, { error: 'forbidden' });
    const origin = req.headers.origin;
    if (origin !== undefined && !allowedOrigins.has(origin)) return reply(403, { error: 'forbidden' });
    const declaredLength = req.headers['content-length'];
    if (declaredLength !== undefined) {
      const length = Number(declaredLength);
      if (!Number.isSafeInteger(length) || length < 0) return reply(400, { error: 'bad_request' }, { Connection: 'close' });
      if (length > deps.limits.maxBodyBytes) return reply(413, { error: 'payload_too_large' }, { Connection: 'close' });
    }

    let auth: AuthResult;
    try {
      auth = await deps.authenticate(req.headers.authorization);
    } catch {
      auth = { ok: false };
    }
    if (!auth.ok) return reply(401, { error: 'unauthorized' }, { 'WWW-Authenticate': 'Bearer' });
    const principal = auth.principal;
    tokenId = principal.id;
    if (workspaceId === null || !principal.workspaces.has(workspaceId)) return reply(404, { error: 'not_found' });

    const readiness = deps.readiness();
    if (!readiness.ready) return reply(503, { error: 'not_ready', reason: readiness.reason });

    const acquired = deps.slots.acquire(principal.id);
    if (acquired === 'global_full') return reply(503, { error: 'busy' });
    if (acquired === 'principal_full') return reply(429, { error: 'too_many_requests' });
    const slot: Slot = acquired;
    try {
      if (!validateMcpAcceptHeader(req.headers.accept).ok) return reply(406, { error: 'not_acceptable' });
      const body = await readBody(req, deps.limits.maxBodyBytes);
      bodyConsumed = true;
      if (body.kind === 'too_large') return reply(413, { error: 'payload_too_large' }, { Connection: 'close' });
      if (body.kind === 'error') return reply(400, { error: 'bad_request' }, { Connection: 'close' });
      tool = auditToolName(body.body);
      const request = new Request(`https://${externalHost}/w/${workspaceId}/mcp`, {
        method: 'POST',
        headers: forwardedHeaders(req.headers),
        body: body.body,
      });
      const response = await runWithSlot(slot, () => deps.handlerFor(principal).fetch(request));
      const completed = await writeResponse(res, response);
      audit(completed ? String(response.status) : 'aborted');
    } catch {
      reply(500, { error: 'internal_error' });
    } finally {
      slot.release();
    }
  };

  const server = createServer({ maxHeaderSize: MAX_HEADER_SIZE }, (req, res) => {
    applySecurityHeaders(res);
    const discard = (): void => {
      req.resume();
    };
    let pathname: string;
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      discard();
      sendJson(res, 404, { error: 'not_found' });
      return;
    }
    if (req.method === 'GET' && pathname === '/health') {
      discard();
      sendJson(res, 200, { status: 'ok' });
      return;
    }
    if (req.method === 'GET' && pathname === '/ready') {
      discard();
      const readiness = deps.readiness();
      if (readiness.ready) sendJson(res, 200, { status: 'ready' });
      else sendJson(res, 503, { status: 'not_ready', reason: readiness.reason });
      return;
    }
    const match = MCP_PATH.exec(pathname);
    if (match?.[1] === undefined) {
      discard();
      sendJson(res, 404, { error: 'not_found' });
      return;
    }
    void handleMcp(req, res, match[1]);
  });
  server.maxConnections = deps.limits.maxConnections;
  server.headersTimeout = deps.limits.headersTimeoutMs;
  server.requestTimeout = deps.limits.requestTimeoutMs;

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(deps.port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  return {
    port: () => {
      const address = server.address();
      return typeof address === 'object' && address !== null ? address.port : 0;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
