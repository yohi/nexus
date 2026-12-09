# Nexus #389 Remote MCP Pilot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a default-disabled `nexus serve-remote` command that serves one dedicated clone, pinned to an
Owner-approved commit, to authenticated private-network MCP clients through a read-only tool allowlist, without
changing any local mode.

**Architecture:** A new `src/server/remote/` module composes the existing runtime (`NexusServerFactory.createRuntime`
→ `createV1RuntimeToolBridge`) with a remote-only listener, static-token authenticator, committed-source boundary,
tool wrapper/projection and readiness latch. Local `serve`, stdio, http-bridge and managed paths are untouched
except for two additive, default-preserving parameters (`loadConfig` `configFilePath`, `registerV2Tools` tool list)
and two optional `NexusRuntime` members.

**Tech Stack:** TypeScript, Node.js ≥ 24, `node:http`, `node:crypto`, `@modelcontextprotocol/server` v2,
Vitest, Git CLI, ripgrep.

**Spec:** [2026-12-10-nexus-389-hybrid-remote-mcp-design.md](../specs/2026-12-10-nexus-389-hybrid-remote-mcp-design.md)

## Global Constraints

- Authority: implementing this plan requires a separate Owner approval. Git commits happen only when the Owner has
  authorised git operations for the execution session; never on `master`; never push/PR/merge without instruction.
- Local modes unchanged: no edits to `resolveLoopbackHost`, `isLoopbackHost`, `assertHttpV2Constraints`,
  `src/server/http-v2/net.ts`, `headers.ts`, `routes.ts`, `entry.ts`. Existing tests must pass unmodified.
- Remote listener binds `127.0.0.1` only. No bind-address config field. No Funnel/public ingress support.
- `contentScope` accepts only `"committed"`; any other value (including `"working-tree"`) is a startup error.
- Remote tool allowlist (exact): `semantic_search`, `grep_search`, `hybrid_search`, `get_context`,
  `get_file_outline`, `get_symbol_source`, `get_symbol_context`, `index_status`. Never `reindex`,
  `get_definition`, `get_references`, `get_implementations`.
- Remote runtime forces: LSP disabled, shared embedding cache disabled, `metricsPort` undefined, config loaded with
  `transportMode: 'v2-http'` (external provider / non-loopback Ollama rejected).
- Token format: `nxr_` + base64url of 32 CSPRNG bytes (43 chars); regex `^nxr_[A-Za-z0-9_-]{43}$`.
- Ids (workspace, token): `^[a-z0-9][a-z0-9-]{0,62}$`. `approvedCommit`: `^[0-9a-f]{40}$` (SHA-1 repos only).
- Remote error codes (exact): `REMOTE_INVALID_ARGUMENT`, `REMOTE_NOT_FOUND`, `REMOTE_UNAVAILABLE`,
  `REMOTE_INTERNAL`. Readiness reasons (exact): `STORAGE_UNAVAILABLE`, `INDEX_PENDING`, `SOURCE_MISMATCH`,
  `INDEX_MISMATCH`, `SOURCE_CHANGED`.
- Default limits (config may only lower): `maxBodyBytes` 1048576, `maxConnections` 32, `headersTimeoutMs` 10000,
  `requestTimeoutMs` 60000, `maxConcurrentRequests` 16, `perPrincipalConcurrency` 4, `toolTimeoutMs` 30000,
  `maxResponseBytes` 4194304, `maxTopK` 50, `maxResults` 200.
- Never log tokens, token hashes, `Authorization` headers, tool arguments, query text, snippets or absolute paths.
- Automated tests use synthetic fixtures only (temporary Git repos created in tests). No real repository, no real
  Tailscale, no real token issuance.
- Verification commands: `npx vitest run <file>`, `npx tsc --noEmit`, `npm run lint`, `npx vitest run`.

## Review Focus

- Path spelling variants (`./src/a.ts`, `src//a.ts`, `src/../src/a.ts`, `.ENV`, `.Env.local`) must resolve to the
  same approved key or `REMOTE_NOT_FOUND`, never bypass the deny rules → test in Task 3.
- File names containing spaces, tabs, newlines or non-ASCII must round-trip through `git ls-tree -z` parsing →
  test in Task 3.
- Authorization header variants (lowercase `bearer`, extra spaces, duplicate/comma-joined headers, token with
  trailing newline) must have defined outcomes → test in Task 2.
- Tool calls arriving while the initial index is still building must get 503 `INDEX_PENDING`, never partial
  results → test in Task 6.
- A result larger than `maxResponseBytes` (e.g. `get_context` on a large file) must return
  `REMOTE_INVALID_ARGUMENT`, never a silently truncated payload → test in Task 4.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `src/server/remote/types.ts` | Shared constants and types (allowlist, principal, error codes, readiness reasons, limits) |
| `src/server/remote/config.ts` | Load/validate remote config JSON |
| `src/server/remote/token-file.ts` | Load/validate token file |
| `src/server/remote/auth.ts` | Static-token `Authenticate`, token generation |
| `src/server/remote/git.ts` | Hardened Git invocation and parsing |
| `src/server/remote/source-boundary.ts` | Approved tree, eligibility, blob verification |
| `src/server/remote/tools.ts` | Allowlisted handler wrapping, projection, error mapping, output scan |
| `src/server/remote/listener.ts` | HTTP listener, routing, header checks, limits, audit |
| `src/server/remote/readiness.ts` | Readiness state/latch, index consistency check |
| `src/server/remote/process-guard.ts` | UID / writable clone / probe path checks |
| `src/server/remote/log-redaction.ts` | Redacting stdout/stderr writer |
| `src/bin/commands/serve-remote.ts` | CLI composition |
| `src/config/index.ts` | + `configFilePath` option |
| `src/server/tools/registry/adapters/v2-adapter.ts`, `src/server/http-v2/server-factory.ts` | + optional tool list |
| `src/server/index.ts`, `src/server/runtime-assembly.ts` | + optional runtime inspection members |
| `src/bin/nexus.ts` | register `serve-remote` |
| `docs/remote/eternal-integration-contract.md`, `SPEC.md`, `docs/configuration.md`, `docs/mcp-tools.md` | Contract and docs |

---

### Task 1: Remote configuration and runtime config loading

**Files:**

- Create: `src/server/remote/types.ts`, `src/server/remote/config.ts`
- Modify: `src/config/index.ts` (`LoadConfigOptions`, `loadConfig` config path resolution)
- Test: `tests/unit/server/remote/config.test.ts`, `tests/unit/config/config-file-path.test.ts`

**Interfaces:**

- Produces (`types.ts`):
  - `export const REMOTE_TOOL_ALLOWLIST = ['semantic_search','grep_search','hybrid_search','get_context','get_file_outline','get_symbol_source','get_symbol_context','index_status'] as const;`
  - `export type RemoteToolName = (typeof REMOTE_TOOL_ALLOWLIST)[number];`
  - `export type RemoteErrorCode = 'REMOTE_INVALID_ARGUMENT' | 'REMOTE_NOT_FOUND' | 'REMOTE_UNAVAILABLE' | 'REMOTE_INTERNAL';`
  - `export type ReadinessReason = 'STORAGE_UNAVAILABLE' | 'INDEX_PENDING' | 'SOURCE_MISMATCH' | 'INDEX_MISMATCH' | 'SOURCE_CHANGED';`
  - `export interface RemotePrincipal { readonly id: string; readonly workspaces: ReadonlySet<string>; readonly tools: ReadonlySet<RemoteToolName>; readonly notAfter?: Date }`
  - `export interface RemoteLimits { maxBodyBytes; maxConnections; headersTimeoutMs; requestTimeoutMs; maxConcurrentRequests; perPrincipalConcurrency; toolTimeoutMs; maxResponseBytes; maxTopK; maxResults }` (all `readonly number`), `export const DEFAULT_REMOTE_LIMITS: RemoteLimits` with the Global Constraints values.
  - `export const REMOTE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;`
- Produces (`config.ts`):
  - `export interface RemoteConfig { readonly schemaVersion: 1; readonly workspace: { readonly id: string; readonly root: string; readonly approvedCommit: string; readonly contentScope: 'committed' }; readonly runtimeConfigPath: string; readonly storageRoot: string; readonly listen: { readonly port: number }; readonly externalHost: string; readonly allowedOrigins: readonly string[]; readonly tokenFile: string; readonly limits: RemoteLimits; readonly forbiddenPathProbes: readonly string[] }` — all paths absolute and realpath-resolved (except `storageRoot` and probes, which may not exist yet: resolve the nearest existing ancestor).
  - `export class RemoteConfigError extends Error {}` — messages name the offending key, never file contents.
  - `export async function loadRemoteConfig(configPath: string): Promise<RemoteConfig>`
- Produces (`src/config/index.ts`): `LoadConfigOptions.configFilePath?: string` — absolute path; when set it replaces `path.join(projectRoot, configFileName ?? '.nexus.json')`.

- [ ] **Step 1: Write failing tests** in `config.test.ts` (temp dirs; write JSON files):
  - `accepts a minimal valid config and fills default limits` → `limits` deep-equals `DEFAULT_REMOTE_LIMITS`, `allowedOrigins` `[]`, `forbiddenPathProbes` `[]`, `contentScope` `'committed'`.
  - `rejects contentScope other than committed` for `'working-tree'` and `'x'` → `RemoteConfigError` matching `/contentScope/`.
  - `rejects unknown keys at any level` for top-level `bindAddress`, `listen.host`, `workspace.extra`, `limits.foo`.
  - `rejects limits above defaults` (`maxTopK: 51`) and non-positive/non-integer limits.
  - `rejects invalid ids, commit and port` (`id: 'Bad_Id'`, `approvedCommit` of 39 chars / uppercase, `port: 0`, `65536`, `'80'`).
  - `rejects runtimeConfigPath, storageRoot or tokenFile inside the workspace root` (including via a symlinked parent).
  - `rejects relative paths` and `rejects externalHost containing a scheme, path or whitespace`.
  - `rejects schemaVersion other than 1` and non-JSON content (message does not include file content).
- [ ] **Step 2: Write failing test** `config-file-path.test.ts`: `loadConfig uses configFilePath instead of <root>/.nexus.json` (root `.nexus.json` sets `projectName: 'a'`, external file sets `'b'` → `'b'`), and `loadConfig without configFilePath still reads <root>/.nexus.json` (→ `'a'`).
- [ ] **Step 3: Run** `npx vitest run tests/unit/server/remote/config.test.ts tests/unit/config/config-file-path.test.ts` — Expected: FAIL (modules/option missing).
- [ ] **Step 4: Implement** `types.ts`, `config.ts`, and the `configFilePath` option. Hand-written validation (no new dependency); each object level checked against an explicit key list.
- [ ] **Step 5: Run** the Step 3 command — Expected: PASS. Run `npx vitest run tests/unit/config` — Expected: PASS (unchanged behaviour).
- [ ] **Step 6: Commit** (if authorised): `feat(remote): リモート設定の読み込みと検証を追加`

---

### Task 2: Token file, static authenticator and token generation

**Files:**

- Create: `src/server/remote/token-file.ts`, `src/server/remote/auth.ts`
- Test: `tests/unit/server/remote/token-file.test.ts`, `tests/unit/server/remote/auth.test.ts`

**Interfaces:**

- Consumes: `RemotePrincipal`, `RemoteToolName`, `REMOTE_TOOL_ALLOWLIST`, `REMOTE_ID_PATTERN` (Task 1).
- Produces:
  - `export interface TokenEntry { readonly id: string; readonly sha256: Buffer; readonly principal: RemotePrincipal }`
  - `export class TokenFileError extends Error {}` (messages name the rule and entry index, never hashes).
  - `export async function loadTokenFile(path: string, ctx: { readonly workspaceIds: ReadonlySet<string>; readonly uid: number }): Promise<readonly TokenEntry[]>`
    File JSON: `{ "schemaVersion": 1, "tokens": [{ "id", "sha256", "workspaces": [..], "tools"?: [..], "notAfter"?: ISO-8601 }] }`; `tools` absent ⇒ full allowlist.
  - `export type AuthResult = { readonly ok: true; readonly principal: RemotePrincipal } | { readonly ok: false }`
  - `export type Authenticate = (authorization: string | undefined) => AuthResult` (synchronous is sufficient for static tokens; the OAuth seam can wrap it later).
  - `export function createStaticTokenAuthenticator(entries: readonly TokenEntry[], now: () => Date): Authenticate`
  - `export function generateRemoteToken(): { readonly token: string; readonly sha256Hex: string }`

- [ ] **Step 1: Write failing tests** `token-file.test.ts` (use `fs.chmod`; skip owner test when not POSIX):
  - `loads a valid file` → entries with `principal.tools` equal to the full allowlist when omitted.
  - `rejects a symlink` (symlink to a valid file) → `TokenFileError /symlink|regular file/`.
  - `rejects group or other permission bits` for modes `0o640`, `0o604`; accepts `0o600`, `0o400`.
  - `rejects owner mismatch` (pass `uid: process.getuid() + 1`).
  - `rejects duplicate ids`, `rejects duplicate hashes`, `rejects malformed hash` (63 chars, uppercase), `rejects empty tokens array`.
  - `rejects unknown workspace ids` and `rejects tools outside the allowlist` (`'reindex'`, `'get_definition'`).
  - `rejects invalid notAfter`, `rejects unknown keys`, `rejects schemaVersion 2`.
  - `error messages never contain the sha256 value`.
- [ ] **Step 2: Write failing tests** `auth.test.ts`:
  - `accepts the matching token` → `ok: true`, `principal.id` equals entry id.
  - `rejects missing header, wrong scheme, malformed token, unknown token` → `{ ok: false }` for `undefined`, `'Basic x'`, `'Bearer nxr_short'`, `'Bearer ' + otherValidToken`.
  - Review Focus: `scheme is case-insensitive` (`'bearer <t>'` → ok); `rejects extra internal whitespace` (`'Bearer  <t>'`), `rejects trailing newline` (`'Bearer <t>\n'`), `rejects comma-joined duplicate headers` (`'Bearer <t>, Bearer <t>'`).
  - `rejects an expired token` (`notAfter` = now − 1 ms) and `accepts before notAfter`.
  - `compares against every entry` (spy on `crypto.timingSafeEqual`: called `entries.length` times for an unknown token).
  - `generateRemoteToken returns a token matching ^nxr_[A-Za-z0-9_-]{43}$ whose sha256 equals sha256Hex`.
- [ ] **Step 3: Run** `npx vitest run tests/unit/server/remote/token-file.test.ts tests/unit/server/remote/auth.test.ts` — Expected: FAIL.
- [ ] **Step 4: Implement.** `loadTokenFile`: `lstat` (must be file) then `open(path, O_RDONLY | O_NOFOLLOW)` and `fstat` on the handle (file, `uid` match, `(mode & 0o077) === 0`), read from the handle. Authenticator: header regex `/^bearer ([^\s,]+)$/i`, token regex from Global Constraints, `createHash('sha256')`, `timingSafeEqual` against every entry without early exit, then `notAfter` check.
- [ ] **Step 5: Run** the Step 3 command — Expected: PASS.
- [ ] **Step 6: Commit** (if authorised): `feat(remote): トークンファイル検証と静的トークン認証を追加`

---

### Task 3: Committed source boundary

**Files:**

- Create: `src/server/remote/git.ts`, `src/server/remote/source-boundary.ts`
- Test: `tests/unit/server/remote/source-boundary.test.ts` (creates temp Git repos with `git init`, commits, mutations)

**Interfaces:**

- Produces (`git.ts`):
  - `export async function runGit(root: string, args: readonly string[], signal?: AbortSignal): Promise<Buffer>` — `execFile('git', ['--no-optional-locks','-c','core.fsmonitor=false','-c','core.hooksPath=/dev/null','-c',`safe.directory=${root}`,'-C',root,...args])`, env `{ PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', HOME: <process HOME> }`, `maxBuffer` 256 MiB.
  - `export type ClonePreconditionFailure = 'NOT_A_CLONE' | 'OBJECT_FORMAT_UNSUPPORTED' | 'HEAD_MISMATCH' | 'DIRTY';`
  - `export class ClonePreconditionError extends Error { readonly reason: ClonePreconditionFailure }`
  - `export async function verifyClonePreconditions(root: string, approvedCommit: string): Promise<void>` — `.git` must be a directory (`lstat`); `rev-parse --show-object-format` = `sha1`; `rev-parse HEAD` = approved; `status --porcelain=v1 -z --untracked-files=all` empty.
  - `export function parseLsTree(output: Buffer): ReadonlyMap<string, string>` — parse `<mode> <type> <oid>\t<path>\0`; keep only `100644`/`100755` blobs; key = path exactly as Git reports it.
  - `export async function loadApprovedTree(root: string, commit: string): Promise<ReadonlyMap<string, string>>` — `ls-tree -r -z --full-tree <commit>`.
- Produces (`source-boundary.ts`):
  - `export type VerifyOutcome = 'ok' | 'not_found' | 'mismatch';`
  - `export function isDeniedPath(relPath: string): boolean` — true when any segment is `.git` or `.nexus`, or the basename (case-insensitive) is `.nexus.json`, `.env`, or starts with `.env.`.
  - `export interface SourceBoundary { normalize(input: string): string | null; verify(relPath: string): Promise<VerifyOutcome>; verifyAll(): Promise<VerifyOutcome>; readVerified(relPath: string): Promise<Buffer | null>; readonly approvedPaths: ReadonlySet<string> }`
  - `export async function createSourceBoundary(opts: { readonly root: string; readonly approvedTree: ReadonlyMap<string, string>; readonly onMismatch: () => void }): Promise<SourceBoundary>`
    - `normalize`: `PathSanitizer.validateProjectRelative` semantics (POSIX-normalised, no `..` escape); returns the key if present in the tree and not denied, else `null`.
    - `verify`: `normalize` → `lstat` regular file → `realpath === <realRoot>/<key>` → read bytes → Git blob id `sha1('blob ' + len + '\0' + bytes)` equals tree oid. `not_found` for absent/denied/symlinked/non-file; `mismatch` for hash difference (also calls `onMismatch`). `ok` results cached per key.
    - `verifyAll`: verifies every eligible approved path; returns `mismatch` if any mismatch.

- [ ] **Step 1: Write failing tests:**
  - `verifyClonePreconditions accepts a clean clone at the approved commit`.
  - `rejects a worktree` (`git worktree add` → `.git` gitfile) → reason `NOT_A_CLONE`.
  - `rejects HEAD mismatch` (new commit after approval) → `HEAD_MISMATCH`.
  - `rejects dirty trees` for a modified tracked file, a staged change and an untracked file → `DIRTY`.
  - `runGit does not execute repository hooks or fsmonitor` (set `core.fsmonitor` to a script writing a marker file; marker absent after `verifyClonePreconditions`).
  - `parseLsTree excludes symlinks and submodules` (fixture with a symlink and a gitlink entry).
  - Review Focus: `parseLsTree round-trips names with spaces, tab, newline and non-ASCII` (`'a b.ts'`, `'t\tab.ts'`, `'n\nl.ts'`, `'日本.ts'`).
  - `isDeniedPath` table: `.env`, `src/.env`, `.Env.local`, `.ENV`, `.git/config`, `x/.git/y`, `.nexus/metadata.db`, `.nexus.json` → true; `env.ts`, `src/environment.ts`, `.envrc` → false.
  - Review Focus: `normalize maps spelling variants to one key` (`./src/a.ts`, `src//a.ts`, `src/../src/a.ts` → `src/a.ts`; `../x`, `/abs/src/a.ts` → `null`).
  - `verify returns not_found for untracked, denied, symlinked file and file under a symlinked directory`.
  - `verify returns mismatch when on-disk bytes differ from the approved blob even if git status is fooled` (modify content and restore mtime/size with `utimes`; same length) and calls `onMismatch` once.
  - `verifyAll returns ok for a clean clone`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/server/remote/source-boundary.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `git.ts` and `source-boundary.ts` per the interfaces.
- [ ] **Step 4: Run** the Step 2 command — Expected: PASS.
- [ ] **Step 5: Commit** (if authorised): `feat(remote): 承認コミット境界とファイル適格性検証を追加`

---

### Task 4: Tool allowlist, response projection and error mapping

**Files:**

- Modify: `src/server/tools/registry/adapters/v2-adapter.ts` (`registerV2Tools` optional `toolNames`), `src/server/http-v2/server-factory.ts` (`V2ServerFactoryDeps.toolNames?`, `instructions?`)
- Create: `src/server/remote/tools.ts`
- Test: `tests/unit/server/remote/tools.test.ts`, `tests/unit/server/tools/registry/v2-adapter-tool-names.test.ts`

**Interfaces:**

- Consumes: `SourceBoundary` (Task 3), `RemoteToolName`, `RemoteLimits`, `RemoteErrorCode` (Task 1), `ToolHandler`, `NexusToolCallResult` (`src/server/tools/types.ts`), `toolResult` (`tool-support.ts`).
- Produces:
  - `registerV2Tools(server, handlers, limits?, toolNames?: readonly ToolName[])` — when `toolNames` is given, only those definitions are registered and only their handlers are required; otherwise unchanged.
  - `createV2McpHandler({ ..., toolNames?, instructions? })` — passes through; defaults unchanged.
  - `export function remoteErrorResult(code: RemoteErrorCode): NexusToolCallResult` — fixed messages: `REMOTE_INVALID_ARGUMENT` "Invalid request.", `REMOTE_NOT_FOUND` "Not found.", `REMOTE_UNAVAILABLE` "Service unavailable.", `REMOTE_INTERNAL` "Internal error."; `structuredContent: { error: true, code, message }`.
  - `export function createRemoteToolHandlers(opts: { readonly base: Record<ToolName, ToolHandler>; readonly boundary: SourceBoundary; readonly limits: RemoteLimits; readonly sensitiveLiterals: readonly string[] }): Record<RemoteToolName, ToolHandler>`
    - `get_context`, `get_file_outline`: `boundary.normalize(args.filePath)` and `verify` **before** calling base; non-`ok` → `REMOTE_NOT_FOUND`; base called with the normalised path.
    - `semantic_search`, `hybrid_search`: drop each `results[i]` whose `chunk.filePath` does not verify `ok`.
    - `grep_search`: drop each `matches[i]` whose `filePath` does not verify `ok`.
    - `get_symbol_source`, `get_symbol_context`, `get_file_outline` results: deep-scan for every `filePath` string; any non-`ok` → `REMOTE_NOT_FOUND`.
    - `index_status`: project to `{ indexStats: { totalFiles, totalChunks, lastIndexedAt, lastFullScanAt }, vectorStats: <numeric fields only>, skippedFiles, pipelineProgress: { totalFiles, processedFiles, status, hasError: boolean }, structuredIndex?: <all fields except lastErrorCode→ kept only if it is an enum code string> }`; no `currentFile`, `lastError`, `pluginHealth`, `sharedEmbeddingCache`.
    - Every handler: per-tool timeout `AbortSignal.any([extra.signal, AbortSignal.timeout(limits.toolTimeoutMs)])`; base `isError` → map `structuredContent.code` (`NEXUS_INVALID_ARGUMENT`→`REMOTE_INVALID_ARGUMENT`, `NEXUS_CONTENT_NOT_FOUND`/`NEXUS_ACCESS_DENIED`→`REMOTE_NOT_FOUND`, `NEXUS_STORAGE_UNAVAILABLE`/`NEXUS_INDEXING_IN_PROGRESS`/`NEXUS_REQUEST_CANCELLED`→`REMOTE_UNAVAILABLE`, anything else→`REMOTE_INTERNAL`); thrown errors → `REMOTE_INTERNAL`; Zod/argument errors → `REMOTE_INVALID_ARGUMENT`.
    - Output scan on success: serialised projection containing any `sensitiveLiterals` entry, or any absolute `filePath`/`path` field → `REMOTE_INTERNAL`; serialised size > `limits.maxResponseBytes` → `REMOTE_INVALID_ARGUMENT`.
    - Result rebuilt with `toolResult(projected)` so `content` text and `structuredContent` match.

- [ ] **Step 1: Write failing tests** (base handlers are fakes returning canned `toolResult(...)`; boundary is a fake with a fixed eligible set):
  - `v2-adapter-tool-names`: `registers only the listed tools` (`tools/list` via in-memory client equals the list) and `default registration is unchanged` (all 12 names).
  - `get_context denies ineligible paths before calling base` (base spy not called; result code `REMOTE_NOT_FOUND`) for `.env`, `../x`, untracked, symlink.
  - `get_context passes the normalised path to base` (`./src/a.ts` → base receives `src/a.ts`).
  - `search results drop ineligible items` for semantic, hybrid (with snippet) and grep.
  - `structured results containing any ineligible filePath become REMOTE_NOT_FOUND` (nested `filePath` in `imports`).
  - `index_status projection omits currentFile, lastError, pluginHealth, sharedEmbeddingCache` (assert key sets exactly).
  - `maps base error codes` (table above) and `thrown errors become REMOTE_INTERNAL with the fixed message` (assert original message absent).
  - `results containing the workspace root, storage root or HOME become REMOTE_INTERNAL`; `an absolute filePath becomes REMOTE_INTERNAL`; `source text containing "/etc/hosts" is returned unchanged`.
  - Review Focus: `a result larger than maxResponseBytes returns REMOTE_INVALID_ARGUMENT` (limits with `maxResponseBytes: 1024`, base returns 2 KiB content; assert no partial `content`).
  - `tool timeout aborts the base call` (base waits on signal; `toolTimeoutMs: 20` → `REMOTE_UNAVAILABLE`).
- [ ] **Step 2: Run** `npx vitest run tests/unit/server/remote/tools.test.ts tests/unit/server/tools/registry/v2-adapter-tool-names.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the adapter parameter, factory pass-through and `tools.ts`.
- [ ] **Step 4: Run** the Step 2 command and `npx vitest run tests/unit/server tests/integration/http-v2` — Expected: PASS.
- [ ] **Step 5: Commit** (if authorised): `feat(remote): 読み取り専用ツール許可リストと応答射影を追加`

---

### Task 5: Streamable HTTP remote listener

**Files:**

- Create: `src/server/remote/listener.ts`
- Test: `tests/unit/server/remote/listener.test.ts`

**Interfaces:**

- Consumes: `Authenticate` (Task 2), `RemoteLimits`, `ReadinessReason`, `RemotePrincipal` (Task 1), `FetchLikeHandler` (`src/server/http-v2/transport.ts`), `validateMcpAcceptHeader`, `applySecurityHeaders` (`headers.ts`, reused unchanged), `resolveLoopbackHost` (unchanged).
- Produces:
  - `export interface AuditRecord { readonly at: string; readonly tokenId: string | null; readonly workspaceId: string | null; readonly tool: string | null; readonly outcome: string; readonly durationMs: number; readonly resultCount?: number }`
  - `export interface RemoteListenerDeps { readonly port: number; readonly workspaceId: string; readonly externalHost: string; readonly allowedOrigins: readonly string[]; readonly limits: RemoteLimits; readonly authenticate: Authenticate; readonly readiness: () => { readonly ready: true } | { readonly ready: false; readonly reason: ReadinessReason }; readonly handlerFor: (principal: RemotePrincipal) => FetchLikeHandler; readonly audit: (record: AuditRecord) => void }`
  - `export interface RemoteListenerHandle { port(): number; close(): Promise<void> }`
  - `export async function startRemoteListener(deps: RemoteListenerDeps): Promise<RemoteListenerHandle>` — binds `resolveLoopbackHost('127.0.0.1')`; sets `maxConnections`, `headersTimeout`, `requestTimeout`, `maxHeaderSize` 16384.
- Request pipeline (exact order and statuses; JSON bodies `{ error: <fixed string> }`):
  1. `GET /health` → 200 `{status:'ok'}`; `GET /ready` → 200 `{status:'ready'}` or 503 `{status:'not_ready', reason}`.
  2. Path must match `^/w/([a-z0-9][a-z0-9-]{0,62})/mcp$`; other paths 404; non-POST on the MCP path 405 with `allow: POST`.
  3. Host (lowercased) must equal `externalHost` or `externalHost + ':443'` → else 403. Origin present and not in `allowedOrigins` → 403.
  4. `content-length` > `maxBodyBytes` → 413.
  5. `authenticate(req.headers.authorization)` fails → 401 with `WWW-Authenticate: Bearer`.
  6. Path id ≠ `workspaceId` or not in `principal.workspaces` → identical 404.
  7. Not ready → 503 `{ error: 'Service unavailable.', reason }`.
  8. Global in-flight ≥ `maxConcurrentRequests` → 503; principal in-flight ≥ `perPrincipalConcurrency` → 429.
  9. Accept header invalid → 406.
  10. Read body with streaming cap (`maxBodyBytes` exceeded → 413), build `Request` with `http://<externalHost>/mcp` URL, call `handlerFor(principal).fetch`, stream the `Response` back.
  - Every request emits one `AuditRecord` (tool name taken from a parsed JSON-RPC `tools/call` body when available, else `null`). Never include headers, body or arguments.

- [ ] **Step 1: Write failing tests** (fake `authenticate`, fake handler returning a fixed `Response`, real HTTP via `fetch` to the bound port):
  - `serves health and ready without auth` and `ready returns 503 with the reason`.
  - `rejects wrong Host with 403`, `accepts externalHost and externalHost:443`, `rejects loopback Host when externalHost differs` (ensures remote does not inherit local Host rules), `rejects non-allowlisted Origin`.
  - `returns 401 with WWW-Authenticate for failed auth` and `does not call the handler`.
  - `unknown and unauthorised workspace ids return identical 404 responses` (compare status, headers subset and body).
  - `returns 503 when not ready` (handler not called).
  - `oversized content-length returns 413 before authentication` (authenticate spy not called) and `streamed body over the cap returns 413` (chunked, no content-length).
  - `global cap returns 503 and per-principal cap returns 429` (handler blocks on a promise; open N+1 requests).
  - `wrong method returns 405 with allow: POST`, `unknown path returns 404`, `bad Accept returns 406`.
  - `listens on 127.0.0.1` (`server.address().address === '127.0.0.1'`).
  - `audit records contain token id and outcome but no Authorization value or body` (serialise records, assert token and query string absent).
- [ ] **Step 2: Run** `npx vitest run tests/unit/server/remote/listener.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `listener.ts`. Do not import or modify `src/server/http-v2/routes.ts` / `net.ts`.
- [ ] **Step 4: Run** the Step 2 command — Expected: PASS.
- [ ] **Step 5: Commit** (if authorised): `feat(remote): リモート専用Streamable HTTPリスナーを追加`

---

### Task 6: Runtime integration, readiness, process guard and `serve-remote`

**Files:**

- Create: `src/server/remote/readiness.ts`, `src/server/remote/process-guard.ts`, `src/server/remote/log-redaction.ts`, `src/bin/commands/serve-remote.ts`
- Modify: `src/server/index.ts` (`NexusRuntime` optional members), `src/server/runtime-assembly.ts` (implement them), `src/bin/nexus.ts` (register command and help line)
- Test: `tests/unit/server/remote/readiness.test.ts`, `tests/unit/server/remote/process-guard.test.ts`, `tests/unit/server/remote/log-redaction.test.ts`, `tests/unit/bin/serve-remote.test.ts`

**Interfaces:**

- Consumes: everything from Tasks 1–5; `NexusServerFactory.createRuntime`, `createV1RuntimeToolBridge`, `createV2McpHandler`, `setWriterLeaseLostHandler`, `loadConfig`.
- Produces (`src/server/index.ts`, optional so other runtimes and tests are unaffected):
  - `NexusRuntime.listIndexedFiles?(): Promise<ReadonlyArray<{ readonly path: string; readonly hash: string }>>` — from `metadataStore.getAllFileNodes()`.
  - `NexusRuntime.onSourceEvent?(listener: (event: IndexEvent) => void): () => void` — invoked for every watcher-derived index event.
- Produces (`readiness.ts`):
  - `export interface RemoteReadiness { state(): { ready: true } | { ready: false; reason: ReadinessReason }; setPending(reason: 'INDEX_PENDING' | 'STORAGE_UNAVAILABLE'): void; markReady(): void; latch(reason: 'SOURCE_MISMATCH' | 'INDEX_MISMATCH' | 'SOURCE_CHANGED'): void }` via `export function createRemoteReadiness(): RemoteReadiness` — initial `INDEX_PENDING`; once latched, `markReady`/`setPending` are ignored.
  - `export async function checkIndexConsistency(files: ReadonlyArray<{ path: string; hash: string }>, boundary: SourceBoundary, hashBytes: (bytes: Buffer) => Promise<string>): Promise<'ok' | 'mismatch'>` — every indexed path must `normalize` to itself, `verify` `ok`, and `hashBytes(readVerified(path))` must equal `hash`. `hashBytes` is the same xxhash64 function the pipeline uses for Merkle `contentHash` (`src/indexer/hash.ts`); add an exported `computeBytesHash(bytes: Uint8Array): Promise<string>` there if none exists, sharing the existing hasher.
- Produces (`process-guard.ts`): `export async function assertProcessIsolation(opts: { readonly uid: number; readonly workspaceRoot: string; readonly probes: readonly string[] }): Promise<void>` — throws `RemoteConfigError` for UID 0, `access(workspaceRoot, W_OK)` succeeding, or any probe readable (`access(R_OK)` succeeds).
- Produces (`log-redaction.ts`): `export function createRedactor(literals: ReadonlyArray<readonly [string, string]>): (text: string) => string` (literals replaced longest-first; then `/nxr_[A-Za-z0-9_-]{43}/g` → `nxr_[REDACTED]`, `/Bearer\s+\S+/gi` → `Bearer [REDACTED]`) and `export function installRedactingStreams(redact: (text: string) => string): { detach(): void }` (patch `process.stdout.write`/`process.stderr.write`, same patching approach as `src/bin/stream-redirect.ts`).
- Produces (`serve-remote.ts`): `export async function runServeRemoteCli(argv: string[], env: NodeJS.ProcessEnv, deps: ServeRemoteCliDependencies): Promise<void>` mirroring `runServeCli` injection style; `export const main`. Flags: `--config <path>` (required), `--generate-token` (prints token and `sha256` line to stdout once, then exits 0; no config needed), `-h/--help`.
- Startup sequence (each failure → stderr fixed message naming the failed check, exit 1; nothing listens):
  1. `loadRemoteConfig`; install redacting streams with literals `[workspace.root,'<workspace>'],[storageRoot,'<storage>'],[env.HOME,'<home>']`.
  2. `assertProcessIsolation`.
  3. `verifyClonePreconditions`; `loadApprovedTree`; `createSourceBoundary({ onMismatch: () => readiness.latch('SOURCE_MISMATCH') })`; `verifyAll` must be `ok`.
  4. `loadTokenFile` with `workspaceIds = {workspace.id}`, `uid = process.getuid()`.
  5. `loadConfig({ projectRoot: workspace.root, configFilePath: runtimeConfigPath, env, transportMode: 'v2-http' })`, then override `storage.{rootDir,metadataDbPath,vectorDbPath}` under `storageRoot` (same relative layout as defaults), `lsp` disabled, `embeddingCache.shared.enabled = false`, `metricsPort = undefined`, `http.maxTopK/maxResultsLimit = limits.maxTopK/maxResults`.
  6. `setWriterLeaseLostHandler` → exit 75 (as `serve`). `createRuntime` → `initialize` → `createV1RuntimeToolBridge`.
  7. Build `createRemoteToolHandlers`, one `createV2McpHandler({ handlers, toolNames: [...principal.tools], limits, instructions: 'Nexus remote read-only code search.' })` per token entry; `startRemoteListener` with `audit` writing one JSON line per record to stderr.
  8. Subscribe `onSourceEvent` → `readiness.latch('SOURCE_CHANGED')`. Poll base `index_status` every 1000 ms until `pipelineProgress.status === 'idle'` and `indexStats.lastIndexedAt !== null`; then `checkIndexConsistency` → `markReady()` or `latch('INDEX_MISMATCH')`. Storage errors during polling → `setPending('STORAGE_UNAVAILABLE')`.
  9. SIGINT/SIGTERM → close listener, bridge, runtime; exit 0.

- [ ] **Step 1: Write failing tests:**
  - `readiness`: `starts INDEX_PENDING`, `markReady makes it ready`, `latch is permanent` (`markReady` after latch keeps the latched reason).
  - `checkIndexConsistency`: `ok for matching hashes`, `mismatch for an indexed path outside the approved tree`, `mismatch for a denied path`, `mismatch for a hash difference`.
  - `process-guard`: `rejects uid 0`, `rejects a writable workspace` (temp dir writable → throws), `accepts a read-only workspace` (`chmod 0o555`; skip when running as root), `rejects a readable probe`, `accepts a missing probe`.
  - `log-redaction`: `replaces literals longest-first`, `masks nxr tokens and Bearer credentials`, `installRedactingStreams redacts console.error output and detach restores` (capture via patched underlying write).
  - `serve-remote` (all deps injected, as `tests/unit/bin` does for `serve`): `exits 1 without --config`, `exits 1 and never starts the listener when` each of: config invalid, isolation fails, clone precondition fails, `verifyAll` mismatch, token file invalid, `loadConfig` rejects external provider; `passes forced overrides to createRuntime` (assert `lsp` disabled, shared cache disabled, `metricsPort` undefined, storage paths under `storageRoot`); `registers each principal's tool set only`; `--generate-token prints a valid token and its sha256 and exits 0`; `SIGTERM closes listener, bridge and runtime`.
  - Review Focus: `tool calls during initial indexing get 503 INDEX_PENDING` (runtime fake whose `index_status` reports `running`; MCP POST → 503 with reason `INDEX_PENDING`).
  - `a source event after ready latches SOURCE_CHANGED` (emit via fake `onSourceEvent`; subsequent POST → 503).
  - `nexus.ts`: `help lists serve-remote` and `existing commands are unchanged` (extend the existing CLI help test).
- [ ] **Step 2: Run** `npx vitest run tests/unit/server/remote tests/unit/bin/serve-remote.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the runtime members, `computeBytesHash` if needed, the three modules and the command.
- [ ] **Step 4: Run** the Step 2 command, then `npx vitest run tests/unit/server tests/unit/bin tests/unit/indexer` — Expected: PASS.
- [ ] **Step 5: Commit** (if authorised): `feat(remote): serve-remoteコマンドとランタイム統合を追加`

---

### Task 7: Integration tests and local compatibility

**Files:**

- Create: `tests/integration/remote/remote-pilot.test.ts`, `tests/integration/remote/fixtures.ts`
- Test: same files; existing suites run unchanged.

**Interfaces:**

- Consumes: `runServeRemoteCli` (Task 6) with real runtime, `embedding.provider: 'test'` in the runtime config (no Ollama in CI), `generateRemoteToken` (Task 2).
- Produces (`fixtures.ts`): `export async function createRemoteFixture(): Promise<{ root: string; approvedCommit: string; siblingWorktree: string; unrelatedRepo: string; storageRoot: string; configPath: string; tokens: { a: string; b: string; expired: string }; cleanup(): Promise<void> }>` — synthetic repo containing `src/a.ts` (with a unique marker string), `src/b.ts`, a tracked `.env.example`, a tracked symlink `link.ts → src/a.ts`, a `.gitignore`d `secret.log` present on disk; a sibling worktree with a different marker; an unrelated repo with another marker; token `a` authorised for all allowlisted tools, token `b` only `grep_search`, token `expired` past `notAfter`. Clone made read-only after committing (`chmod -R a-w`, restored in `cleanup` and temporarily for mutation tests) so `assertProcessIsolation` passes; token file mode `0o600`. Skip the whole suite when running as root (read-only checks are meaningless for UID 0).

- [ ] **Step 1: Write failing tests** in `remote-pilot.test.ts` (start the command in-process with injected `exit`, wait for `/ready` 200, call MCP over real HTTP using the request helpers pattern from `tests/integration/http-v2/http-server.test.ts`):
  - `normal use`: token `a` `tools/list` equals the 8 allowlisted names; `grep_search`, `hybrid_search`, `get_context` on `src/a.ts`, `get_symbol_source` for a symbol from `src/a.ts`, `index_status` all succeed with project-relative paths.
  - `token b sees only grep_search` and `calling hybrid_search with token b returns the unknown-tool error`.
  - `reindex and LSP tools are absent for every token`.
  - `denials`: `get_context` on `.env.example`, `link.ts`, `secret.log`, `.git/config`, `../<unrelated>/x.ts` → `REMOTE_NOT_FOUND`; grep for the sibling and unrelated markers returns zero matches; no response body anywhere contains `siblingWorktree`, `unrelatedRepo`, `root` or `storageRoot` absolute paths.
  - `auth`: expired token → 401; unknown workspace id → 404 identical to token-authorised-but-wrong-id.
  - `rotation`: rewrite token file (add `c`), restart → `a` and `c` work; remove `a`, restart → `a` gets 401, `c` works.
  - `committed boundary`: modifying `src/a.ts` while running → `/ready` 503 `SOURCE_CHANGED` and tool calls 503; restart with HEAD ≠ `approvedCommit` → exit 1, nothing listening.
  - `cleanup`: SIGTERM → port closed, runtime closed, a subsequent start on the same storage succeeds (no stale writer claim).
  - `writer ownership`: starting local `nexus serve` for the same clone with `NEXUS_STORAGE_ROOT_DIR` (and metadata/vector paths) pointing at the remote `storageRoot` while remote runs fails closed through writer admission, and the remote stays ready.
  - `logs`: captured stdout/stderr for the whole test contain no token, `root`, `storageRoot` or HOME.
  - `local compatibility`: a local HTTP v2 server started for the same fixture's sibling worktree still rejects non-loopback Host and exposes all 12 tools (proves the remote work did not change local behaviour).
- [ ] **Step 2: Run** `npx vitest run tests/integration/remote` — Expected: FAIL before Task 6 is wired, PASS after; if it passes immediately, verify the assertions exercise the real command.
- [ ] **Step 3: Fix** any defect found in Tasks 1–6 within those tasks' files (no new modules).
- [ ] **Step 4: Run** full verification: `npx tsc --noEmit`, `npm run lint`, `npx vitest run` — Expected: all PASS, no existing test modified.
- [ ] **Step 5: Commit** (if authorised): `test(remote): リモートパイロットの統合テストを追加`

---

### Task 8: Eternal integration contract and documentation

**Files:**

- Create: `docs/remote/eternal-integration-contract.md`, `docs/remote/remote-config.example.json`, `docs/remote/token-file.example.json`
- Modify: `SPEC.md` (new section "Managed Remote (pilot)" after §9; §10.1 exclusions sentence about remote routing updated to reference it), `docs/configuration.md` (remote config reference), `docs/mcp-tools.md` (remote allowlist note), `README.md` / `README.ja.md` only a one-line pointer if the CLI command list is documented there
- Test: `tests/unit/docs/` — add or extend a docs test that the example JSON files load with `loadRemoteConfig` / `loadTokenFile` schema validation (hash is a dummy 64-hex value; no real token)

**Interfaces:**

- Consumes: final names and fields from Tasks 1–6.

- [ ] **Step 1: Write failing test** `remote examples validate`: `remote-config.example.json` passes `loadRemoteConfig` (after substituting temp paths for the documented placeholders) and `token-file.example.json` passes `loadTokenFile` schema checks (mode/owner checks applied to a temp copy).
- [ ] **Step 2: Run** `npx vitest run tests/unit/docs` — Expected: FAIL.
- [ ] **Step 3: Write** `eternal-integration-contract.md` from design §8 with the final command, flags, config keys, startup checks and exit codes, readiness reasons, operating contract (no pull/checkout while running; commit update procedure), rotation procedure (add → restart → switch clients → remove → restart → confirm old token 401), Owner-approved manual storage recovery, Tailscale reference topology (`tailscale serve` → `127.0.0.1:<port>`, Funnel off, ACL), dedicated UID requirements, and the explicit statement that cost-policy compliance is not established by Nexus. Add the example files with placeholders only. Update SPEC/configuration/mcp-tools as listed; keep local-mode text unchanged.
- [ ] **Step 4: Run** `npx vitest run tests/unit/docs` and `npx markdownlint-cli2 docs/remote/*.md` (MD013 line-length findings are acceptable, matching repository baseline) — Expected: tests PASS; no non-MD013 lint errors.
- [ ] **Step 5: Run** `npm run build` (public CLI surface changed) — Expected: success.
- [ ] **Step 6: Commit** (if authorised): `docs(remote): Eternal連携契約とリモート設定リファレンスを追加`

---

## Completion criteria (whole plan)

- All eight tasks' tests pass; `npx tsc --noEmit`, `npm run lint`, `npx vitest run`, `npm run build` succeed.
- No existing test changed; local-mode source files listed in Global Constraints unchanged (`git diff --stat` check).
- Stop at the Human Owner Checkpoint after implementation. Real-repository (MarkView) operation, production token
  issuance, Tailscale configuration, deployment and exposure remain separate approvals.
