# Nexus #389 Remote MCP Pilot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a default-disabled `nexus serve-remote` command that serves one dedicated clone, pinned to an
Owner-approved commit, to authenticated private-network MCP clients through a read-only tool allowlist, without
changing any local mode.

**Architecture:** A new `src/server/remote/` module composes the existing runtime (`createRuntimeAssembly` →
`createV1RuntimeToolBridge`) with a remote-only listener, async authenticator seam (static tokens), committed-source
boundary (path eligibility, source verification, returned-content provenance), tool wrapper/projection and readiness
latch. Local paths are untouched except for additive, default-preserving options: `loadConfig` `configFilePath`,
`registerV2Tools` options, `RuntimeAssemblyDependencies` remote options (`metricsHttp`, `logRedactor`,
`onSourceEvent`, `watcherStartFailure`).

**Tech Stack:** TypeScript, Node.js ≥ 24, `node:http`, `node:crypto`, `node:async_hooks`,
`@modelcontextprotocol/server` v2, Vitest, Git CLI, ripgrep.

**Spec:** [2026-12-10-nexus-389-hybrid-remote-mcp-design.md](../specs/2026-12-10-nexus-389-hybrid-remote-mcp-design.md)

## Global Constraints

- Authority: implementing this plan requires a separate Owner approval. Git commits happen only when the Owner has
  authorised git operations for the execution session; never on `master`; never push/PR/merge without instruction.
- Local modes unchanged: no edits to `resolveLoopbackHost`, `isLoopbackHost`, `assertHttpV2Constraints`,
  `src/server/http-v2/net.ts`, `headers.ts`, `routes.ts`, `entry.ts`. Every new option defaults to today's
  behaviour. Existing tests must pass unmodified; if an existing test must change, the change must not weaken its
  assertions and is listed separately from added compatibility tests.
- Remote listener binds `127.0.0.1` only. No bind-address config field. No Funnel/public ingress support.
- `contentScope` accepts only `"committed"`; any other value (including `"working-tree"`) is a startup error.
- Remote tool allowlist (exact): `semantic_search`, `grep_search`, `hybrid_search`, `get_context`,
  `get_file_outline`, `get_symbol_source`, `get_symbol_context`, `index_status`. Never `reindex`,
  `get_definition`, `get_references`, `get_implementations`.
- Remote runtime: LSP disabled, shared embedding cache disabled, `metricsHttp: 'disabled'`,
  `watcherStartFailure: 'fatal'`, `logRedactor` set, `onSourceEvent` set; config loaded from `runtimeConfigPath` with
  `env: {}` and `transportMode: 'v2-http'`; startup refuses if any `NEXUS_*` variable is in `process.env`.
- `Authenticate` is `(authorization: string | undefined) => Promise<AuthResult>` everywhere; the listener awaits it
  and treats rejection as 401.
- Token format: `nxr_` + base64url of 32 CSPRNG bytes (43 chars); regex `^nxr_[A-Za-z0-9_-]{43}$`.
- Ids (workspace, token): `^[a-z0-9][a-z0-9-]{0,62}$`. `approvedCommit`: `^[0-9a-f]{40}$` (SHA-1 repos only).
- Remote error codes and fixed messages (exact): `REMOTE_INVALID_ARGUMENT` "Invalid request.", `REMOTE_NOT_FOUND`
  "Not found.", `REMOTE_UNAVAILABLE` "Service unavailable.", `REMOTE_INTERNAL` "Internal error.". Readiness reasons
  (exact): `STORAGE_UNAVAILABLE`, `INDEX_PENDING`, `SOURCE_MISMATCH`, `INDEX_MISMATCH`, `SOURCE_CHANGED`.
- Default limits (config may only lower): `maxBodyBytes` 1048576, `maxConnections` 32, `headersTimeoutMs` 10000,
  `requestTimeoutMs` 60000, `maxConcurrentRequests` 16, `perPrincipalConcurrency` 4, `toolTimeoutMs` 30000,
  `maxResponseBytes` 4194304, `maxTopK` 50, `maxResults` 200.
- Never log tokens, token hashes, `Authorization` headers, tool arguments, query text, snippets or absolute paths.
- No automatic storage deletion or recovery on any mismatch.
- Automated tests use synthetic fixtures only (temporary Git repos created in tests). No real repository, no real
  Tailscale, no real token issuance.
- Verification commands: `npx vitest run <file>`, `npx tsc --noEmit`, `npm run lint`, `npx vitest run`.

## Review Focus

- Path spelling variants (`./src/a.ts`, `src//a.ts`, `src/../src/a.ts`, `.ENV`, `.Env.local`) must resolve to the
  same approved key or `REMOTE_NOT_FOUND`, never bypass the deny rules → test in Task 3.
- File names containing spaces, tabs, newlines or non-ASCII must round-trip through `git ls-tree -z` parsing and
  provenance line slicing → test in Task 3.
- Authorization header variants (lowercase `bearer`, extra spaces, comma-joined headers, trailing newline) must have
  defined outcomes → test in Task 2.
- Tool calls while the initial index is still building, or while queue/drain work is pending, must get 503
  `INDEX_PENDING`, never partial results → test in Task 6.
- A result larger than `maxResponseBytes` must return `REMOTE_INVALID_ARGUMENT`, never a truncated payload → test in
  Task 4.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `src/server/remote/types.ts` | Shared constants and types |
| `src/server/remote/config.ts` | Load/validate remote config JSON |
| `src/server/remote/token-file.ts` | Load/validate token file (descriptor-pinned) |
| `src/server/remote/auth.ts` | Async `Authenticate` (static tokens), token generation |
| `src/server/remote/git.ts` | Hardened Git invocation, clone preconditions, `ls-tree` parsing |
| `src/server/remote/source-boundary.ts` | Path eligibility, source verification, provenance helpers |
| `src/server/remote/slots.ts` | Ref-counted global/per-principal concurrency slots shared by listener and tools |
| `src/server/remote/tools.ts` | Allowlisted handler wrapping, provenance, projection, error mapping, output scan |
| `src/server/remote/listener.ts` | HTTP listener, routing, header checks, limits, audit |
| `src/server/remote/readiness.ts` | Readiness latch, readiness predicate, index consistency check |
| `src/server/remote/process-guard.ts` | Environment / UID / writable clone / probe path checks |
| `src/server/remote/log-redaction.ts` | Redactor and redacting stdout/stderr writer |
| `src/bin/commands/serve-remote.ts` | CLI composition |
| `src/config/index.ts` | + `configFilePath` option |
| `src/server/tools/registry/adapters/v2-adapter.ts`, `src/server/http-v2/server-factory.ts` | + registration options |
| `src/server/runtime/assembly-types.ts`, `src/server/runtime-assembly.ts`, `src/server/index.ts`, `src/server/runtime/logging.ts`, `src/server/runtime/events.ts`, `src/indexer/watcher.ts`, `src/indexer/hash.ts` | + remote runtime options (defaults preserve local behaviour) |
| `src/bin/nexus.ts` | register `serve-remote` |
| `docs/remote/*`, `SPEC.md`, `docs/configuration.md`, `docs/mcp-tools.md` | Contract and docs |

---

### Task 1: Remote configuration and runtime config loading

**Files:**

- Create: `src/server/remote/types.ts`, `src/server/remote/config.ts`
- Modify: `src/config/index.ts` (`LoadConfigOptions`, config path resolution in `loadConfig`)
- Test: `tests/unit/server/remote/config.test.ts`, `tests/unit/config/config-file-path.test.ts`

**Interfaces:**

- Produces (`types.ts`):
  - `REMOTE_TOOL_ALLOWLIST` (the 8 names, `as const`), `type RemoteToolName`.
  - `type RemoteErrorCode`, `REMOTE_ERROR_MESSAGES: Readonly<Record<RemoteErrorCode, string>>` (Global Constraints values).
  - `type ReadinessReason`.
  - `interface RemotePrincipal { readonly id: string; readonly workspaces: ReadonlySet<string>; readonly tools: ReadonlySet<RemoteToolName>; readonly notAfter?: Date }`
  - `type AuthResult = { readonly ok: true; readonly principal: RemotePrincipal } | { readonly ok: false }`
  - `type Authenticate = (authorization: string | undefined) => Promise<AuthResult>`
  - `interface RemoteLimits` (10 `readonly number` fields), `DEFAULT_REMOTE_LIMITS`, `REMOTE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/`.
- Produces (`config.ts`):
  - `interface RemoteConfig { readonly schemaVersion: 1; readonly workspace: { readonly id: string; readonly root: string; readonly approvedCommit: string; readonly contentScope: 'committed' }; readonly runtimeConfigPath: string; readonly storageRoot: string; readonly listen: { readonly port: number }; readonly externalHost: string; readonly allowedOrigins: readonly string[]; readonly tokenFile: string; readonly limits: RemoteLimits; readonly forbiddenPathProbes: readonly string[] }`
    - `workspace.root` is realpath-resolved. `tokenFile`, `runtimeConfigPath`, `storageRoot` and probes are kept **exactly as specified** (absolute); canonical forms are computed only for checks and never returned.
  - `class RemoteConfigError extends Error {}` — messages name the offending key, never file contents.
  - `async function loadRemoteConfig(configPath: string): Promise<RemoteConfig>`
    - Containment: for `tokenFile`, `runtimeConfigPath`, `storageRoot`, take `realpath` of the nearest existing ancestor of `dirname(path)` (or of the path for `storageRoot`) and reject if it equals or is inside `realpath(workspace.root)`.
- Produces (`src/config/index.ts`): `LoadConfigOptions.configFilePath?: string` — when set, replaces `path.join(projectRoot, configFileName ?? '.nexus.json')`.

- [ ] **Step 1: Write failing tests** in `config.test.ts` (temp dirs):
  - `accepts a minimal valid config and fills default limits` → `limits` equals `DEFAULT_REMOTE_LIMITS`; `allowedOrigins`/`forbiddenPathProbes` `[]`; `contentScope` `'committed'`.
  - `keeps tokenFile exactly as specified` (config points at a symlink outside the clone → returned `tokenFile` is the symlink path, not its target).
  - `rejects a tokenFile inside the clone via a symlinked parent directory` (`/outside/link-dir → <clone>/sub`, `tokenFile: /outside/link-dir/tokens.json`).
  - `rejects runtimeConfigPath or storageRoot inside the workspace root`.
  - `rejects contentScope other than committed` (`'working-tree'`, `'x'`).
  - `rejects unknown keys at any level` (`bindAddress`, `listen.host`, `workspace.extra`, `limits.foo`).
  - `rejects limits above defaults or non-positive/non-integer`.
  - `rejects invalid ids, commit and port` (`'Bad_Id'`, 39-char / uppercase commit, port `0`, `65536`, `'80'`).
  - `rejects relative paths`, `rejects externalHost with scheme, path or whitespace`, `rejects schemaVersion ≠ 1`, `rejects non-JSON without echoing content`.
- [ ] **Step 2: Write failing tests** in `config-file-path.test.ts`: `uses configFilePath instead of <root>/.nexus.json` (root sets `projectName: 'a'`, external `'b'` → `'b'`); `without configFilePath still reads <root>/.nexus.json` (→ `'a'`).
- [ ] **Step 3: Run** `npx vitest run tests/unit/server/remote/config.test.ts tests/unit/config/config-file-path.test.ts` — Expected: FAIL (modules/option missing).
- [ ] **Step 4: Implement** `types.ts`, `config.ts` (hand-written validation, explicit key lists per level, no new dependency) and `configFilePath`.
- [ ] **Step 5: Run** the Step 3 command and `npx vitest run tests/unit/config` — Expected: PASS.
- [ ] **Step 6: Commit** (if authorised): `feat(remote): リモート設定の読み込みと検証を追加`

---

### Task 2: Token file, async authenticator and token generation

**Files:**

- Create: `src/server/remote/token-file.ts`, `src/server/remote/auth.ts`
- Test: `tests/unit/server/remote/token-file.test.ts`, `tests/unit/server/remote/auth.test.ts`

**Interfaces:**

- Consumes: `RemotePrincipal`, `AuthResult`, `Authenticate`, `REMOTE_TOOL_ALLOWLIST`, `REMOTE_ID_PATTERN` (Task 1).
- Produces:
  - `interface TokenEntry { readonly id: string; readonly sha256: Buffer; readonly principal: RemotePrincipal }`
  - `class TokenFileError extends Error {}` (rule name and entry index only, never hashes).
  - `async function loadTokenFile(specifiedPath: string, ctx: { readonly workspaceIds: ReadonlySet<string>; readonly uid: number }): Promise<readonly TokenEntry[]>`
    - Order (any failure → `TokenFileError`): parent directory `stat` owned by `ctx.uid` or `0` and `(mode & 0o022) === 0`; `lstat(specifiedPath)` regular file; `open(specifiedPath, O_RDONLY | O_NOFOLLOW)`; `fstat(fd)` regular file, `uid === ctx.uid`, `(mode & 0o077) === 0`, `dev`/`ino` equal to the `lstat` result; read from `fd`; close.
    - JSON `{ "schemaVersion": 1, "tokens": [{ "id", "sha256", "workspaces", "tools"?, "notAfter"? }] }`; `tools` absent ⇒ full allowlist.
  - `function createStaticTokenAuthenticator(entries: readonly TokenEntry[], now: () => Date): Authenticate` — internally synchronous, returns a resolved promise.
  - `function generateRemoteToken(): { readonly token: string; readonly sha256Hex: string }`

- [ ] **Step 1: Write failing tests** `token-file.test.ts` (skip owner/mode tests when running as root):
  - `loads a valid file` → tools default to the full allowlist.
  - `rejects a symlink at the specified path` → `/symlink|regular file/`.
  - `rejects a file swapped between lstat and open` (inject `fs` seam: `lstat` returns ino A, `fstat` ino B) → `/changed/`.
  - `rejects a group/other-writable parent directory` (`0o777` parent).
  - `rejects group or other permission bits` (`0o640`, `0o604`); accepts `0o600`, `0o400`.
  - `rejects owner mismatch` (`uid: process.getuid() + 1`).
  - `rejects duplicate ids`, `duplicate hashes`, `malformed hash` (63 chars, uppercase), `empty tokens`, `unknown workspace ids`, `tools outside the allowlist` (`'reindex'`, `'get_definition'`), `invalid notAfter`, `unknown keys`, `schemaVersion 2`.
  - `error messages never contain the sha256 value`.
- [ ] **Step 2: Write failing tests** `auth.test.ts`:
  - `accepts the matching token` (`await` → `ok: true`, `principal.id`).
  - `rejects missing header, wrong scheme, malformed token, unknown token`.
  - Review Focus: `scheme is case-insensitive`; `rejects extra internal whitespace`, `trailing newline`, `comma-joined duplicate headers`.
  - `rejects an expired token` (`notAfter` = now − 1 ms); `accepts before notAfter`.
  - `compares against every entry` (spy `crypto.timingSafeEqual`: called `entries.length` times for an unknown token).
  - `returns a Promise` (`authenticate(x) instanceof Promise`).
  - `generateRemoteToken` matches `^nxr_[A-Za-z0-9_-]{43}$` and its sha256 equals `sha256Hex`.
- [ ] **Step 3: Run** `npx vitest run tests/unit/server/remote/token-file.test.ts tests/unit/server/remote/auth.test.ts` — Expected: FAIL.
- [ ] **Step 4: Implement.** Header regex `/^bearer ([^\s,]+)$/i`; token regex from Global Constraints; `timingSafeEqual` against every entry without early exit; then `notAfter`.
- [ ] **Step 5: Run** the Step 3 command — Expected: PASS.
- [ ] **Step 6: Commit** (if authorised): `feat(remote): トークンファイル検証と静的トークン認証を追加`

---

### Task 3: Committed source boundary

**Files:**

- Create: `src/server/remote/git.ts`, `src/server/remote/source-boundary.ts`
- Test: `tests/unit/server/remote/git.test.ts`, `tests/unit/server/remote/source-boundary.test.ts` (temp Git repos)

**Interfaces:**

- Produces (`git.ts`):
  - `async function runGit(root: string, args: readonly string[], signal?: AbortSignal): Promise<Buffer>` — `execFile('git', ['--no-optional-locks','-c','core.fsmonitor=false','-c','core.hooksPath=/dev/null','-c',`safe.directory=${root}`,'-C',root,...args])` with env exactly `{ PATH, HOME, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ATTR_NOSYSTEM: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' }`, `maxBuffer` 256 MiB.
  - `type ClonePreconditionFailure = 'NOT_A_CLONE' | 'OBJECT_FORMAT_UNSUPPORTED' | 'FORBIDDEN_GIT_CONFIG' | 'HEAD_MISMATCH' | 'DIRTY'`; `class ClonePreconditionError extends Error { readonly reason: ClonePreconditionFailure }`.
  - `async function verifyClonePreconditions(root: string, approvedCommit: string): Promise<void>` — in this order: `.git` is a directory (`lstat`); `rev-parse --show-object-format` = `sha1`; `config --local --name-only --list` has no key matching `/^(include\.|includeif\.|filter\.)|^core\.(fsmonitor|hookspath)$/i`; `rev-parse HEAD` = approved; `status --porcelain=v1 -z --untracked-files=all` empty.
  - `function parseLsTree(output: Buffer): ReadonlyMap<string, string>` — `<mode> <type> <oid>\t<path>\0`; keep only `100644`/`100755` blobs.
  - `async function loadApprovedTree(root: string, commit: string): Promise<ReadonlyMap<string, string>>`.
- Produces (`source-boundary.ts`):
  - `type VerifyOutcome = 'ok' | 'not_found' | 'mismatch'`
  - `function isDeniedPath(relPath: string): boolean` — any segment `.git` or `.nexus`; basename (case-insensitive) `.nexus.json`, `.env` or starting with `.env.`.
  - `interface SourceBoundary { normalize(input: string): string | null; verify(relPath: string): Promise<VerifyOutcome>; verifyAll(): Promise<VerifyOutcome>; verifiedBytes(relPath: string): Promise<Buffer | null>; verifiedLines(relPath: string): Promise<readonly string[] | null>; readonly approvedPaths: ReadonlySet<string> }`
  - `async function createSourceBoundary(opts: { readonly root: string; readonly approvedTree: ReadonlyMap<string, string>; readonly onMismatch: () => void }): Promise<SourceBoundary>`
    - `normalize`: `validateProjectRelative` semantics; returns the key if in the tree and not denied, else `null` (path eligibility).
    - `verify`: `normalize` `null` → `not_found`. For an eligible key: missing file, symlink, non-regular file, `realpath ≠ <realRoot>/<key>`, or Git blob id (`sha1('blob ' + len + '\0' + bytes)`) ≠ tree oid → `mismatch` and `onMismatch()` (source verification). `ok` cached per key.
    - `verifyAll`: `mismatch` if any eligible approved path is not `ok` (missing included).
    - `verifiedLines`: UTF-8 decode of `verifiedBytes` split on `'\n'` (same splitting as `get_context`), `null` unless `verify` is `ok`.

- [ ] **Step 1: Write failing tests** `git.test.ts`:
  - `verifyClonePreconditions accepts a clean clone at the approved commit`.
  - `rejects a worktree` → `NOT_A_CLONE`; `rejects HEAD mismatch` → `HEAD_MISMATCH`; `rejects modified, staged and untracked changes` → `DIRTY`.
  - `rejects forbidden local config keys` for `filter.x.clean`, `include.path`, `includeIf.gitdir:/x.path`, `core.fsmonitor`, `core.hooksPath` → `FORBIDDEN_GIT_CONFIG`.
  - `runGit ignores global config` (`HOME` with a `.gitconfig` defining `alias`/`core.pager` side effect is not applied) and `does not execute hooks` (marker file absent).
  - `parseLsTree excludes symlinks and submodules`.
  - Review Focus: `parseLsTree round-trips names with spaces, tab, newline and non-ASCII`.
- [ ] **Step 2: Write failing tests** `source-boundary.test.ts`:
  - `isDeniedPath` table: `.env`, `src/.env`, `.Env.local`, `.ENV`, `.git/config`, `x/.git/y`, `.nexus/metadata.db`, `.nexus.json` → true; `env.ts`, `src/environment.ts`, `.envrc` → false.
  - Review Focus: `normalize maps spelling variants to one key`; `../x`, `/abs/src/a.ts` → `null`.
  - `verify returns not_found for untracked and denied paths` (access decision; `onMismatch` not called).
  - `verify returns mismatch for an approved file that is missing` and `for an approved regular file replaced by a symlink` and `by a directory` (`onMismatch` called).
  - `verify returns mismatch when bytes differ even if git status is fooled` (same length, mtime restored).
  - `verifyAll returns mismatch when an approved file is missing`; `ok` for a clean clone.
  - `verifiedLines returns lines of the verified file including names with non-ASCII`.
- [ ] **Step 3: Run** `npx vitest run tests/unit/server/remote/git.test.ts tests/unit/server/remote/source-boundary.test.ts` — Expected: FAIL.
- [ ] **Step 4: Implement** per the interfaces.
- [ ] **Step 5: Run** the Step 3 command — Expected: PASS.
- [ ] **Step 6: Commit** (if authorised): `feat(remote): 承認コミット境界とファイル適格性検証を追加`

---

### Task 4: Tool allowlist, provenance, projection and error mapping

**Files:**

- Create: `src/server/remote/slots.ts`, `src/server/remote/tools.ts`
- Modify: `src/server/tools/registry/adapters/v2-adapter.ts`, `src/server/http-v2/server-factory.ts`
- Test: `tests/unit/server/remote/slots.test.ts`, `tests/unit/server/remote/tools.test.ts`, `tests/unit/server/remote/tools-transport.test.ts`, `tests/unit/server/tools/registry/v2-adapter-options.test.ts`

**Interfaces:**

- Consumes: `SourceBoundary` (Task 3); `RemoteToolName`, `RemoteLimits`, `RemoteErrorCode`, `REMOTE_ERROR_MESSAGES`, `ReadinessReason` (Task 1); `ToolHandler`, `NexusToolCallResult`; `toolResult`; `classifyErrorMessage` (`src/server/errors.ts`).
- Produces (adapter, local defaults unchanged):
  - `interface V2RegistrationOptions { readonly toolNames?: readonly ToolName[]; readonly resultMapper?: (result: NexusToolCallResult) => NexusToolCallResult; readonly argumentErrorResult?: () => NexusToolCallResult }`
  - `registerV2Tools(server, handlers, limits?, options?: V2RegistrationOptions)` — `toolNames` restricts registration (only listed handlers required); `resultMapper` defaults to `withErrorCode`; when `argumentErrorResult` is set, a throw from `toZodV4Object(...).parse(args)` returns it instead of propagating.
  - `V2ServerFactoryDeps` gains `registration?: V2RegistrationOptions` and `instructions?: string`, passed through.
- Produces (`slots.ts`):
  - `interface Slot { retain(): void; release(): void }` — ref-counted; freed when the count reaches 0.
  - `interface SlotGate { acquire(principalId: string): Slot | 'global_full' | 'principal_full' }`; `function createSlotGate(limits: Pick<RemoteLimits, 'maxConcurrentRequests' | 'perPrincipalConcurrency'>): SlotGate`
  - `function runWithSlot<T>(slot: Slot, work: () => T): T` and `function currentSlot(): Slot | undefined` (`AsyncLocalStorage`).
- Produces (`tools.ts`):
  - `function remoteErrorResult(code: RemoteErrorCode): NexusToolCallResult` — `structuredContent: { error: true, code, message: REMOTE_ERROR_MESSAGES[code] }`.
  - `function createRemoteToolHandlers(opts: { readonly base: Record<ToolName, ToolHandler>; readonly boundary: SourceBoundary; readonly limits: RemoteLimits; readonly sensitiveLiterals: readonly string[]; readonly isLatched: () => boolean; readonly latch: (reason: 'SOURCE_MISMATCH' | 'INDEX_MISMATCH') => void }): Record<RemoteToolName, ToolHandler>`
  - Behaviour per handler, in order:
    1. Path tools (`get_context`, `get_file_outline`): `normalize` + `verify` before calling base; `not_found` → `REMOTE_NOT_FOUND`; `mismatch` → `REMOTE_UNAVAILABLE`; base receives the normalised path.
    2. Call base inside `currentSlot()?.retain()` … `release()` on settle; race with `AbortSignal.timeout(limits.toolTimeoutMs)` combined with the request signal; on timeout return `REMOTE_UNAVAILABLE` immediately and discard the late result.
    3. Base `isError` → `classifyErrorMessage(structuredContent.message)` → mapping from design §6.6; thrown → `REMOTE_INTERNAL`.
    4. Provenance (design §6.3 c) using `verifiedLines`: search items failing the check are dropped and `latch('INDEX_MISMATCH')` for `chunk.content`, `latch('SOURCE_MISMATCH')` for `snippet`/`lineText`; `get_context` content mismatch → `latch('SOURCE_MISMATCH')`, `REMOTE_UNAVAILABLE`; structured results: every `filePath` found by deep scan must `verify` `ok` (`not_found` → `REMOTE_NOT_FOUND`) and every source-text string field (`source`, `text`, `content`) must occur in that file's verified bytes (else `latch('SOURCE_MISMATCH')`, `REMOTE_UNAVAILABLE`).
    5. `index_status` projection (design §6.4; exact key sets in the test).
    6. Output scan: sensitive literal or absolute `filePath`/`path` → `REMOTE_INTERNAL`; size > `maxResponseBytes` → `REMOTE_INVALID_ARGUMENT`.
    7. `isLatched()` re-check → `REMOTE_UNAVAILABLE` (in-flight latch).
    8. Return `toolResult(projected)`.

- [ ] **Step 1: Write failing tests** `v2-adapter-options.test.ts`: `registers only toolNames`; `default registration and withErrorCode unchanged` (all 12 tools; a local error still gets a `NEXUS_*` code); `resultMapper replaces withErrorCode`; `argumentErrorResult is returned for invalid arguments`.
- [ ] **Step 2: Write failing tests** `slots.test.ts`: `global and principal caps`; `slot is freed only after all retains are released`; `currentSlot is visible inside runWithSlot across awaits`.
- [ ] **Step 3: Write failing tests** `tools.test.ts` (fake base handlers returning `errorResult`/`toolResult` like the real ones; fake boundary):
  - `get_context denies ineligible paths before calling base` (`.env`, `../x`, untracked; base not called; `REMOTE_NOT_FOUND`) and `passes the normalised path`.
  - `base error without code maps to the remote code` (message `"ENOENT: no such file"` → `REMOTE_NOT_FOUND`; `"database is locked"` → `REMOTE_UNAVAILABLE`; `"boom"` → `REMOTE_INTERNAL`; original message absent).
  - `stale vector chunk is dropped and latches INDEX_MISMATCH` (metadata valid; `chunk.content` not in lines).
  - `legacy vector row without generationId containing non-approved text is dropped`.
  - `grep lineText or snippet differing from verified lines latches SOURCE_MISMATCH and is not returned`.
  - `get_context content differing from verified lines returns REMOTE_UNAVAILABLE`.
  - `structured result with an ineligible nested filePath → REMOTE_NOT_FOUND`; `with source text not in the file → REMOTE_UNAVAILABLE`.
  - `index_status projection key sets` exact.
  - `sensitive literal → REMOTE_INTERNAL`; `absolute filePath → REMOTE_INTERNAL`; `"/etc/hosts" inside source text is returned`.
  - Review Focus: `result larger than maxResponseBytes → REMOTE_INVALID_ARGUMENT` (no partial content).
  - `timeout returns REMOTE_UNAVAILABLE and keeps the slot retained until base settles`.
  - `latch during an in-flight call returns REMOTE_UNAVAILABLE`.
- [ ] **Step 4: Write failing tests** `tools-transport.test.ts` (real `createV2McpHandler` with `registration: { toolNames, resultMapper: identity, argumentErrorResult: () => remoteErrorResult('REMOTE_INVALID_ARGUMENT') }`, request via fetch-style `Request`): `REMOTE_NOT_FOUND survives the complete adapter`; `REMOTE_INVALID_ARGUMENT survives` (Zod-level failure, e.g. `startLine: 0`); `SDK schema validation errors contain no workspace root, storage root or HOME` (wrong type for `filePath`).
- [ ] **Step 5: Run** `npx vitest run tests/unit/server/remote/slots.test.ts tests/unit/server/remote/tools.test.ts tests/unit/server/remote/tools-transport.test.ts tests/unit/server/tools/registry/v2-adapter-options.test.ts` — Expected: FAIL.
- [ ] **Step 6: Implement** adapter options, factory pass-through, `slots.ts`, `tools.ts`.
- [ ] **Step 7: Run** the Step 5 command and `npx vitest run tests/unit/server tests/integration/http-v2` — Expected: PASS.
- [ ] **Step 8: Commit** (if authorised): `feat(remote): 読み取り専用ツール許可リストと応答出自検証を追加`

---

### Task 5: Streamable HTTP remote listener

**Files:**

- Create: `src/server/remote/listener.ts`
- Test: `tests/unit/server/remote/listener.test.ts`

**Interfaces:**

- Consumes: `Authenticate`, `RemoteLimits`, `ReadinessReason`, `RemotePrincipal`, `REMOTE_TOOL_ALLOWLIST` (Task 1); `SlotGate`, `runWithSlot` (Task 4); `FetchLikeHandler`; `validateMcpAcceptHeader`, `applySecurityHeaders` (reused unchanged); `resolveLoopbackHost` (unchanged).
- Produces:
  - `interface AuditRecord { readonly at: string; readonly tokenId: string | null; readonly workspaceId: string | null; readonly tool: RemoteToolName | '(unknown)' | null; readonly outcome: string; readonly durationMs: number }`
  - `interface RemoteListenerDeps { readonly port: number; readonly workspaceId: string; readonly externalHost: string; readonly allowedOrigins: readonly string[]; readonly limits: RemoteLimits; readonly authenticate: Authenticate; readonly readiness: () => { readonly ready: true } | { readonly ready: false; readonly reason: ReadinessReason }; readonly slots: SlotGate; readonly handlerFor: (principal: RemotePrincipal) => FetchLikeHandler; readonly audit: (record: AuditRecord) => void }`
  - `interface RemoteListenerHandle { port(): number; close(): Promise<void> }`; `async function startRemoteListener(deps: RemoteListenerDeps): Promise<RemoteListenerHandle>` — binds `resolveLoopbackHost('127.0.0.1')`; sets `maxConnections`, `headersTimeout`, `requestTimeout`, `maxHeaderSize` 16384.
  - Pipeline (exact order; JSON bodies with fixed strings): health/ready → path `^/w/([a-z0-9][a-z0-9-]{0,62})/mcp$` else 404, non-POST 405 → Host (`externalHost` or `externalHost:443`, lowercased) else 403, Origin not allowlisted 403 → `content-length` > `maxBodyBytes` 413 → `await authenticate(...)` (rejection → 401) failure 401 + `WWW-Authenticate: Bearer` → workspace id mismatch/unauthorised identical 404 → not ready 503 with reason → `slots.acquire` (`global_full` 503, `principal_full` 429) → Accept 406 → read body with streaming cap 413 → `runWithSlot(slot, () => handlerFor(principal).fetch(request))` → stream response → listener releases its slot reference when the response finishes or the connection closes. Each remote tool handler retains its own reference from entry through all asynchronous verification and projection, so it cannot start base work after the listener releases its reference without remaining counted against the concurrency limits.
- Audit: `workspaceId` = configured id only when matched, else `null`; `tool` = allowlisted name from a parsed `tools/call`, `'(unknown)'` for any other name, `null` when absent; one record per request.

- [ ] **Step 1: Write failing tests:**
  - `serves health and ready without auth`; `ready returns 503 with reason`.
  - `rejects wrong Host`, `accepts externalHost and externalHost:443`, `rejects loopback Host when externalHost differs`, `rejects non-allowlisted Origin`.
  - `returns 401 with WWW-Authenticate when authentication fails` and `when the authenticator rejects` (handler not called).
  - `unknown and unauthorised workspace ids return identical 404 responses`.
  - `returns 503 when not ready`.
  - `oversized content-length → 413 before authentication`; `streamed body over the cap → 413`.
  - `global cap → 503`, `per-principal cap → 429`.
  - `405 with allow: POST`, `404 unknown path`, `406 bad Accept`.
  - `listens on 127.0.0.1`.
  - `audit records contain no Authorization value or body`; `an arbitrary tool name is recorded as (unknown)`; `an unknown workspace id is recorded as null`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/server/remote/listener.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `listener.ts` without importing or modifying `routes.ts` / `net.ts`.
- [ ] **Step 4: Run** the Step 2 command — Expected: PASS.
- [ ] **Step 5: Commit** (if authorised): `feat(remote): リモート専用Streamable HTTPリスナーを追加`

---

### Task 6: Runtime integration, readiness, process guard and `serve-remote`

**Files:**

- Create: `src/server/remote/readiness.ts`, `src/server/remote/process-guard.ts`, `src/server/remote/log-redaction.ts`, `src/bin/commands/serve-remote.ts`
- Modify: `src/server/runtime/assembly-types.ts`, `src/server/runtime-assembly.ts`, `src/server/index.ts` (`NexusServerOptions` + initialize metrics/watcher branches), `src/server/runtime/logging.ts`, `src/server/runtime/events.ts`, `src/indexer/watcher.ts`, `src/indexer/hash.ts`, `src/bin/nexus.ts`
- Test: `tests/unit/server/remote/readiness.test.ts`, `tests/unit/server/remote/process-guard.test.ts`, `tests/unit/server/remote/log-redaction.test.ts`, `tests/unit/server/runtime-remote-options.test.ts`, `tests/unit/bin/serve-remote.test.ts`

**Interfaces:**

- Produces (runtime options; all optional, defaults = current behaviour):
  - `RuntimeAssemblyDependencies.metricsHttp?: 'enabled' | 'disabled'` → `NexusServerOptions.metricsHttp`; `'disabled'` skips `MetricsHttpServer`, the dashboard status endpoint, `syncMetricsPortFile` and `createRegistrationClient`.
  - `RuntimeAssemblyDependencies.logRedactor?: (text: string) => string` → `createRuntimeLogging(storageRoot, { redact })`, applied in `onLog` before the timestamped line is written.
  - `RuntimeAssemblyDependencies.onSourceEvent?: (event: { readonly type: string; readonly filePath: string }) => void` → passed through `EventProcessingManager` to `FileWatcher`, called synchronously for every watcher-originated event before enqueueing; wired at construction, i.e. before `watcher.start()`.
  - `RuntimeAssemblyDependencies.watcherStartFailure?: 'warn' | 'fatal'` → `NexusServerOptions.watcherStartFailure`; `'fatal'` rethrows `EMFILE`/`ENOSPC` from `watcher.start()` so `initialize()` rejects.
  - `export async function computeBytesHash(bytes: Uint8Array): Promise<string>` in `src/indexer/hash.ts` — same xxhash64 hex as the pipeline's Merkle `contentHash` (reuse the existing hasher).
- Produces (`readiness.ts`):
  - `interface RemoteReadiness { state(): { ready: true } | { ready: false; reason: ReadinessReason }; setPending(reason: 'INDEX_PENDING' | 'STORAGE_UNAVAILABLE'): void; markReady(expectedEventCount: number): boolean; latch(reason: 'SOURCE_MISMATCH' | 'INDEX_MISMATCH' | 'SOURCE_CHANGED'): void; recordSourceEvent(): void; sourceEventCount(): number; isLatched(): boolean }`; `function createRemoteReadiness(): RemoteReadiness` — starts `INDEX_PENDING`; `markReady` succeeds only if not latched and `sourceEventCount() === expectedEventCount`; latch is permanent.
  - `async function isRuntimeSettled(d: RuntimeDiagnostics, indexStatus: () => Promise<Record<string, unknown>>): Promise<boolean>` — all conditions of design §6.5 readiness step 3.
  - `async function checkIndexConsistency(files: ReadonlyArray<{ path: string; hash: string }>, boundary: SourceBoundary): Promise<'ok' | 'mismatch'>` — uses `computeBytesHash(verifiedBytes(path))`.
- Produces (`process-guard.ts`): `async function assertProcessIsolation(opts: { readonly env: NodeJS.ProcessEnv; readonly uid: number; readonly workspaceRoot: string; readonly probes: readonly string[] }): Promise<void>` — throws `RemoteConfigError` for any `NEXUS_*` key, UID 0, writable `workspaceRoot` (`access W_OK` succeeds), or a readable probe.
- Produces (`log-redaction.ts`): `function createRedactor(literals: ReadonlyArray<readonly [string, string]>): (text: string) => string` (longest literal first; then `/nxr_[A-Za-z0-9_-]{43}/g` → `nxr_[REDACTED]`, `/Bearer\s+\S+/gi` → `Bearer [REDACTED]`); `function installRedactingStreams(redact): { detach(): void }` (same patching approach as `src/bin/stream-redirect.ts`).
- Produces (`serve-remote.ts`): `async function runServeRemoteCli(argv: string[], env: NodeJS.ProcessEnv, deps: ServeRemoteCliDependencies): Promise<void>` (injection style of `runServeCli`; deps include `createRuntimeAssembly`); flags `--config <path>`, `--generate-token`, `-h/--help`.
- Startup sequence (each failure → fixed stderr message naming the check, exit 1, nothing listening):
  1. `loadRemoteConfig`; redactor with `[[workspace.root,'<workspace>'],[storageRoot,'<storage>'],[env.HOME,'<home>']]`; `installRedactingStreams`.
  2. `assertProcessIsolation` (includes the `NEXUS_*` refusal).
  3. `createRemoteReadiness()`; `verifyClonePreconditions`; `loadApprovedTree`; `createSourceBoundary({ onMismatch: () => readiness.latch('SOURCE_MISMATCH') })`; `verifyAll` must be `ok`.
  4. `loadTokenFile(config.tokenFile, { workspaceIds: {workspace.id}, uid })`.
  5. `loadConfig({ projectRoot: workspace.root, configFilePath: runtimeConfigPath, env: {}, transportMode: 'v2-http' })` + forced overrides (design §5.4).
  6. `setWriterLeaseLostHandler` → exit 75. `createRuntimeAssembly(config, { metricsHttp: 'disabled', logRedactor, onSourceEvent: () => { readiness.recordSourceEvent(); readiness.latch('SOURCE_CHANGED'); }, watcherStartFailure: 'fatal' })` → `runtime.initialize()` → `createV1RuntimeToolBridge(runtime.createServer())`.
  7. `createSlotGate`; `createRemoteToolHandlers({ isLatched: readiness.isLatched, latch: readiness.latch, sensitiveLiterals: [root, storageRoot, HOME] })`; one `createV2McpHandler` per token entry with `registration: { toolNames: [...principal.tools], resultMapper: (r) => r, argumentErrorResult: () => remoteErrorResult('REMOTE_INVALID_ARGUMENT') }`; `startRemoteListener` with audit as one JSON line per record on stderr.
  8. Poll every 1000 ms: `isRuntimeSettled` (errors → `setPending('STORAGE_UNAVAILABLE')`); when settled, `n = sourceEventCount()`, `checkIndexConsistency(await diagnostics.metadataStore.getAllFileNodes(), boundary)`; `ok` → `markReady(n)` (false → keep polling only if not latched), `mismatch` → `latch('INDEX_MISMATCH')`.
  9. SIGINT/SIGTERM → close listener, bridge, runtime; exit 0.

- [ ] **Step 1: Write failing tests** `runtime-remote-options.test.ts`:
  - `remote runtime does not start a metrics HTTP server, write a metrics port file or register with the aggregator` (`metricsHttp: 'disabled'`; no listening socket besides none; port file absent; registration spy not called).
  - `local runtime retains automatic metrics port assignment` (default options → metrics server listening, port file written).
  - `logRedactor is applied to indexer.log and its rotations` (force rotation by writing > 10 MiB through `onLog` in a test seam; all `indexer.log*` files lack the literal).
  - `local runtime logging is unchanged` (no redactor → literal present in `indexer.log`).
  - `onSourceEvent fires for a change during initialize()` (modify a file between assembly and `initialize()` resolution).
  - `watcherStartFailure fatal rejects initialize on EMFILE and ENOSPC` (inject watcher start error); `default warn keeps today's non-fatal behaviour`.
- [ ] **Step 2: Write failing tests** `readiness.test.ts`:
  - `starts INDEX_PENDING`; `latch is permanent`; `markReady fails when a source event happened after the count was taken` (source change during consistency validation).
  - Review Focus: `isRuntimeSettled is false when progress is idle but queue size, postScan, pendingDrainCount or full-rebuild recovery is pending` (one case each).
  - `checkIndexConsistency`: `ok`; `mismatch` for a path outside the tree, a denied path, a hash difference.
- [ ] **Step 3: Write failing tests** `process-guard.test.ts` (`rejects NEXUS_* env`, `uid 0`, `writable workspace`, `readable probe`; accepts read-only workspace and missing probe; skip when root) and `log-redaction.test.ts` (longest-first literals; token/Bearer masking; `installRedactingStreams` redacts `console.error` and `detach` restores).
- [ ] **Step 4: Write failing tests** `serve-remote.test.ts` (all deps injected):
  - `exits 1 without --config`; `exits 1 and never starts the listener when` config invalid / `NEXUS_*` present / isolation fails / clone precondition fails / `verifyAll` mismatch / token file invalid / `loadConfig` rejects external provider / `initialize` rejects (watcher fatal).
  - `passes loadConfig env {} and configFilePath` and `passes remote runtime options and forced overrides to createRuntimeAssembly`.
  - `registers each principal's tool set only`; `--generate-token prints a valid token and its sha256 and exits 0`; `SIGTERM closes listener, bridge and runtime`.
  - Review Focus: `tool calls during initial indexing get 503 INDEX_PENDING`.
  - `a source event after ready latches SOURCE_CHANGED and subsequent calls get 503`.
- [ ] **Step 5: Run** `npx vitest run tests/unit/server/remote tests/unit/server/runtime-remote-options.test.ts tests/unit/bin/serve-remote.test.ts` — Expected: FAIL.
- [ ] **Step 6: Implement** runtime options, `computeBytesHash`, the three modules, the command and `nexus.ts` registration (help line `serve-remote  Start the remote read-only MCP server (private network, token auth)`).
- [ ] **Step 7: Run** the Step 5 command, then `npx vitest run tests/unit/server tests/unit/bin tests/unit/indexer` — Expected: PASS, existing tests unmodified.
- [ ] **Step 8: Commit** (if authorised): `feat(remote): serve-remoteコマンドとランタイム統合を追加`

---

### Task 7: Integration tests and local compatibility

**Files:**

- Create: `tests/integration/remote/remote-pilot.test.ts`, `tests/integration/remote/fixtures.ts`
- Test: same files; existing suites run unchanged.

**Interfaces:**

- Consumes: `runServeRemoteCli` (Task 6) with the real runtime and `embedding.provider: 'test'` in the runtime config; `generateRemoteToken` (Task 2).
- Produces (`fixtures.ts`): `async function createRemoteFixture(): Promise<{ root: string; approvedCommit: string; siblingWorktree: string; unrelatedRepo: string; storageRoot: string; configPath: string; tokenFilePath: string; tokens: { a: string; b: string; expired: string }; writeTokens(entries: ReadonlyArray<{ id: string; token: string; tools?: string[] }>): Promise<void>; makeWritable(): Promise<void>; makeReadOnly(): Promise<void>; cleanup(): Promise<void> }>` — synthetic repo with `src/a.ts` (unique marker), `src/b.ts`, tracked `.env.example`, tracked symlink `link.ts → src/a.ts`, gitignored `secret.log` on disk; sibling worktree and unrelated repo with their own markers; token `a` (all tools), `b` (`grep_search` only), `expired`; before making the clone read-only, create `<root>/.nexus/` owned by the runtime UID with mode `0700` and add `.nexus/` to `.git/info/exclude`; then remove write permission from the clone root and tracked source while preserving write access to `.nexus/`; token file `0o600`. The suite is skipped when running as root.

- [ ] **Step 1: Write failing tests** (start in-process, wait for `/ready` 200, MCP over real HTTP following `tests/integration/http-v2/http-server.test.ts` request helpers):
  - `normal use`: token `a` lists exactly the 8 tools; grep, hybrid, `get_context` on `src/a.ts`, `get_symbol_source` for a symbol in `src/a.ts`, `index_status` succeed with relative paths.
  - `token b sees only grep_search`; `hybrid_search with token b → unknown-tool error`; `reindex and LSP tools absent for every token`.
  - `denials`: `get_context` on `.env.example`, `link.ts`, `secret.log`, `.git/config`, `../x` → `REMOTE_NOT_FOUND`; sibling/unrelated markers never found; no response contains `siblingWorktree`, `unrelatedRepo`, `root` or `storageRoot`.
  - `auth`: expired → 401; unknown workspace id identical to authorised-but-wrong id (404).
  - `symlinked token file`: config `tokenFile` is a symlink to a valid file → startup exits 1 and the port is not listening.
  - `rotation`: add `c` → restart → `a` and `c` work; remove `a` → restart → `a` 401, `c` works.
  - `committed boundary`: `makeWritable`, modify `src/a.ts` while running → `/ready` 503 `SOURCE_CHANGED`, tool calls 503; restart with HEAD ≠ `approvedCommit` → exit 1; delete an approved file before start → exit 1 (`verifyAll` mismatch).
  - `index/content inconsistency prevents disclosure`: after `ready`, replace the vector rows for `src/a.ts` through the test-only store handle with chunks whose `content` is non-approved text → semantic results exclude them and `/ready` reports `INDEX_MISMATCH`.
  - `cleanup`: SIGTERM → port closed; a subsequent start on the same storage succeeds.
  - `writer ownership`: local `nexus serve` for the same clone with `NEXUS_STORAGE_ROOT_DIR` (and metadata/vector paths) at the remote `storageRoot` fails closed via writer admission; remote stays ready.
  - `metrics`: no metrics port file in `storageRoot`; no extra listening port owned by the process besides the remote port.
  - `logs`: captured stdout/stderr and every `storageRoot/indexer.log*` contain no token, `root`, `storageRoot` or HOME.
  - `local compatibility`: a local HTTP v2 server for the sibling worktree still rejects non-loopback Host and exposes all 12 tools with `NEXUS_*` error codes.
- [ ] **Step 2: Run** `npx vitest run tests/integration/remote` — Expected: PASS once Tasks 1–6 are complete; if any test passes before the relevant code exists, tighten it until it fails without that code.
- [ ] **Step 3: Fix** defects found in Tasks 1–6 within those tasks' files (no new modules).
- [ ] **Step 4: Run** `npx tsc --noEmit`, `npm run lint`, `npx vitest run` — Expected: all PASS; no existing test modified (or each modification justified as non-weakening).
- [ ] **Step 5: Commit** (if authorised): `test(remote): リモートパイロットの統合テストを追加`

---

### Task 8: Eternal integration contract and documentation

**Files:**

- Create: `docs/remote/eternal-integration-contract.md`, `docs/remote/remote-config.example.json`, `docs/remote/token-file.example.json`
- Modify: `SPEC.md` (new section "Managed Remote (pilot)" after §9; §10.1 exclusion sentence references it), `docs/configuration.md`, `docs/mcp-tools.md`; README files only for a one-line command pointer if commands are listed there
- Test: `tests/unit/docs/remote-examples.test.ts`

**Interfaces:**

- Consumes: final names and fields from Tasks 1–6.

- [ ] **Step 1: Write failing test** `remote examples validate`: the config example passes `loadRemoteConfig` after substituting temp paths for documented placeholders; the token example passes `loadTokenFile` on a temp copy with mode `0o600` (dummy 64-hex hash, no real token).
- [ ] **Step 2: Run** `npx vitest run tests/unit/docs/remote-examples.test.ts` — Expected: FAIL.
  - [ ] **Step 3: Write** the contract from design §8 with: command, flags, exit conditions; config keys; environment rules (no `NEXUS_*`, private `HOME`); clone creation and Git config restrictions; token file placement (regular file, parent directory rules, outside clone); readiness reasons and the readiness sequence; operating contract and commit update procedure; rotation procedure ending with old-token 401 confirmation; Owner-approved manual storage recovery only; Tailscale reference topology (`tailscale serve` → `127.0.0.1:<port>`, Funnel off, ACL); dedicated UID; logging locations (`indexer.log*` redacted, private storage); no metrics server in remote mode; explicitly document provisioning `<clone>/.nexus/` as a runtime-UID-owned `0700` directory excluded via `.git/info/exclude` before making the source read-only; explicit statement that cost-policy compliance is not established by Nexus; residual risks. Placeholders only in examples. Local-mode text in SPEC/docs unchanged.
- [ ] **Step 4: Run** the Step 2 command and `npx markdownlint-cli2 docs/remote/*.md` — Expected: PASS; no non-MD013 findings (MD013 matches repository baseline).
- [ ] **Step 5: Run** `npm run build` — Expected: success.
- [ ] **Step 6: Commit** (if authorised): `docs(remote): Eternal連携契約とリモート設定リファレンスを追加`

---

## Completion criteria (whole plan)

- All eight tasks' tests pass; `npx tsc --noEmit`, `npm run lint`, `npx vitest run`, `npm run build` succeed.
- Local-mode files listed in Global Constraints unchanged (`git diff --stat` check); new options default to current
  behaviour; existing tests unmodified or justified as non-weakening.
- Stop at the Human Owner Checkpoint after implementation. Real-repository (MarkView) operation, production token
  issuance, Tailscale configuration, deployment and exposure remain separate approvals.
