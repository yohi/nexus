/** Shared constants and types for the Nexus #389 remote MCP pilot. */

export const REMOTE_TOOL_ALLOWLIST = [
  'semantic_search',
  'grep_search',
  'hybrid_search',
  'get_context',
  'get_file_outline',
  'get_symbol_source',
  'get_symbol_context',
  'index_status',
] as const;

export type RemoteToolName = (typeof REMOTE_TOOL_ALLOWLIST)[number];

export const isRemoteToolName = (value: unknown): value is RemoteToolName =>
  typeof value === 'string' && (REMOTE_TOOL_ALLOWLIST as readonly string[]).includes(value);

export type RemoteErrorCode =
  | 'REMOTE_INVALID_ARGUMENT'
  | 'REMOTE_NOT_FOUND'
  | 'REMOTE_UNAVAILABLE'
  | 'REMOTE_INTERNAL';

export const REMOTE_ERROR_MESSAGES: Readonly<Record<RemoteErrorCode, string>> = Object.freeze({
  REMOTE_INVALID_ARGUMENT: 'Invalid request.',
  REMOTE_NOT_FOUND: 'Not found.',
  REMOTE_UNAVAILABLE: 'Service unavailable.',
  REMOTE_INTERNAL: 'Internal error.',
});

export type ReadinessReason =
  | 'STORAGE_UNAVAILABLE'
  | 'INDEX_PENDING'
  | 'SOURCE_MISMATCH'
  | 'INDEX_MISMATCH'
  | 'SOURCE_CHANGED';

export interface RemotePrincipal {
  readonly id: string;
  readonly workspaces: ReadonlySet<string>;
  readonly tools: ReadonlySet<RemoteToolName>;
  readonly notAfter?: Date;
}

export type AuthResult = { readonly ok: true; readonly principal: RemotePrincipal } | { readonly ok: false };

/** Authentication seam (design §6.1). Always asynchronous so a future OAuth verifier can replace it. */
export type Authenticate = (authorization: string | undefined) => Promise<AuthResult>;

export interface RemoteLimits {
  readonly maxBodyBytes: number;
  readonly maxConnections: number;
  readonly headersTimeoutMs: number;
  readonly requestTimeoutMs: number;
  readonly maxConcurrentRequests: number;
  readonly perPrincipalConcurrency: number;
  readonly toolTimeoutMs: number;
  readonly maxResponseBytes: number;
  readonly maxTopK: number;
  readonly maxResults: number;
}

export const DEFAULT_REMOTE_LIMITS: RemoteLimits = Object.freeze({
  maxBodyBytes: 1_048_576,
  maxConnections: 32,
  headersTimeoutMs: 10_000,
  requestTimeoutMs: 60_000,
  maxConcurrentRequests: 16,
  perPrincipalConcurrency: 4,
  toolTimeoutMs: 30_000,
  maxResponseBytes: 4_194_304,
  maxTopK: 50,
  maxResults: 200,
});

export const REMOTE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;
