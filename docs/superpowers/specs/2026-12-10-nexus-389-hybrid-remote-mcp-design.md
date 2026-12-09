# Nexus #389 — Hybrid Local / Remote MCP and Eternal Integration Design

**Issue:** [#389 — Hybrid local / remote MCP with Eternal integration](https://github.com/yohi/nexus/issues/389)
**Counterpart:** [yohi/eternal#2 — Hybrid MCP service hosting and Nexus integration](https://github.com/yohi/eternal/issues/2)
**Date:** 2026-12-10 (JST)
**Baseline:** `master` at `3b4a6e1` (v2.12.0); Eternal SPEC at `8b08051`.
**Scope / authority:** Design APPROVED_WITH_NOTES by the Owner (2026-12-10); notes F-001..F-004 and Owner
decisions are incorporated below and summarised in §14. Implementation plan:
[2026-12-10-nexus-389-remote-mcp-pilot.md](../plans/2026-12-10-nexus-389-remote-mcp-pilot.md). Product
implementation, infrastructure construction, Tailscale changes, production token issuance, network exposure,
deployment, edits to existing issues, independent reviews and follow-up tasks are NOT APPROVED. Stop at the Human
Owner Checkpoint (§12).

## 1. Intent

Let the Owner's own MCP clients (OpenCode and Claude Code on other machines, later agents such as Freedom) search
code that lives on the home AI-agent PC (Ubuntu Server, Core Ultra 7 270K Plus, 64 GB RAM), over a private network,
without changing how Nexus behaves for ordinary local use.

Remote access is a product-delivery capability, not a performance optimisation. It must reuse the existing Nexus
runtime, storage, search engines, tool implementations and LSP; it must not become a second search implementation.

## 2. Goals, non-goals, anti-goals

Goals:

1. A separate, default-disabled **Remote entry** (Streamable HTTP) that serves one explicitly registered workspace.
2. Per-request authentication and per-request authorisation of workspace and tool.
3. A read-only tool allowlist decided from actual handler behaviour, with a file-eligibility boundary for every
   tool that returns source text or paths.
4. Standalone (stdio), Managed Local (http-bridge / managed loopback server) and `nexus serve` (HTTP v2) behave
   exactly as today, including their loopback-only binding and Host/Origin checks.
5. A versioned deployment contract that Eternal can implement without reading Nexus internals.
6. An authentication seam that a future OAuth 2.1 resource-server implementation can replace without touching
   routing, authorisation or tools.

Non-goals (this initiative):

- ChatGPT, OpenAI Secure MCP Tunnel and any ChatGPT-specific OAuth requirement.
- A public Internet HTTPS endpoint.
- OAuth 2.1, JWKS validation, Protected Resource Metadata, or an authorisation server (Keycloak, Authentik, Auth0).
- Multi-workspace routing, Global Manager (#81), resource optimisation (#303), dashboard changes (#286).
- A general MCP gateway, synchronisation of another machine's working directory, arbitrary filesystem access.

Anti-goals (failure even if it "works"):

- Any change that relaxes `resolveLoopbackHost` / `isAllowedHostHeader` / `isAllowedOriginHeader` for local modes.
- Reaching a workspace, tool or file because a request came from inside the private network.
- Silently serving a different workspace or worktree than the one the request named.
- Disclosing secrets, `.git` internals, Nexus storage, absolute host paths or tokens through results, errors or logs.
- Exposing uncommitted content without an explicit grant.

## 3. Current state (findings that shape the design)

| Area | Today (v2.12.0) | Consequence |
| --- | --- | --- |
| HTTP v2 (`src/server/http-v2/`) | Bind via `resolveLoopbackHost`; per-request Host/Origin must be loopback; stateless, a new `McpServer` per request (`createMcpHandler(() => new McpServer(...))`). No authentication. | Remote needs its own listener and route table. Per-request server construction makes per-principal tool registration natural. |
| Tool registration (`registerV2Tools`) | Iterates all of `TOOL_DEFINITIONS`; throws on a missing handler. | Needs an explicit allowlist parameter; local callers keep passing the full set. |
| Tool arguments | No tool accepts a project root, storage path or config. Paths are project-relative. | Good: workspace selection is never in tool arguments. |
| `get_context` | `PathSanitizer.sanitize` (lexical + realpath containment) then `LocalContentStore` / `readFile` of **any** file under the root. | Remote could read `.env`, `.git/config`, `.nexus/*`, gitignored files. **Must be closed before remote exposure** (§6.3). |
| `grep_search` | ripgrep `--json` with validated globs, cwd = root, no `--hidden` / `--no-ignore`. | Hidden and gitignored files are skipped by ripgrep defaults; untracked non-ignored files are included. |
| `index_status` | Returns `pipelineProgress.currentFile`, free-form `lastError`, `pluginHealth`, shared-cache `reason`. | Needs a sanitised remote projection (§6.4). |
| Errors | `sanitizeErrorMessage` blocks paths only under `/home`, `/Users`, `/tmp`, `/var`, `/etc`, `/opt`, `..`. | Container paths such as `/srv/...` or `/workspace/...` pass through. Remote needs root-aware redaction. |
| LSP navigation | Launch gated by `trust-policy.ts` (approved executable, hash, version, project root). Results validated to project-relative paths. | Read-only for the workspace; spawns a language server process. Excluded from the pilot (Owner decision, §12). |
| Storage default | `<projectRoot>/.nexus/` | Remote deployment should place storage outside the dedicated clone so the clone can be read-only. |
| External embedding | HTTP v2 rejects external providers through transport constraint checks. | Remote must apply the same rejection; Ollama on the same host is the supported provider. |

## 4. Approaches

Considered (the Owner chose **A**):

- **A. Remote entry in the workspace runtime process (chosen).** A new command path with its own listener, route
  table, authenticator, workspace binding and filtered tool registry, calling the same `buildToolHandlers` output as
  local modes. Trade-off: the network-facing listener shares a process with the storage writer; a local client
  cannot use the same storage concurrently (mitigated by a dedicated clone and storage).
- **B. Authenticating front process forwarding to the existing loopback server.** Rejected: it must parse and filter
  JSON-RPC (a small MCP gateway), the loopback server still exposes `reindex`, and it rewrites Host/Origin to
  loopback — tunnelling around the loopback contract that #389 forbids.
- **C. Ingress-only authentication (trust headers from a proxy).** Rejected: ingress authentication must not
  replace upstream workspace/tool authorisation, and proxy headers are spoofable.

Authentication candidates (pilot = **1**):

| # | Method | Fits pilot | Notes |
| --- | --- | --- | --- |
| 1 | Private network + static Bearer token | Yes (chosen) | Claude Code / OpenCode can send headers. Token is the identity; private network is defence in depth, never sufficient on its own. |
| 2 | Tailnet identity (Tailscale `whois` / identity headers) | Future | Real per-user identity without an AS, but ties Nexus to one network vendor; identity headers must not be trusted unless verified against the local Tailscale daemon. |
| 3 | OAuth 2.1 resource server (JWT + JWKS + Protected Resource Metadata) | Future | Required for third-party or public clients. Replaces the authenticator only (§6.1). |
| 4 | mutual TLS | No | Client support in Claude Code / OpenCode unverified; certificate operations exceed pilot needs. |

## 5. Architecture

```mermaid
flowchart TD
    subgraph Remote device
      RC[Claude Code / OpenCode]
    end
    subgraph Home AI-agent PC
      TS[Tailscale node: tailnet ACL + tailscale serve HTTPS]
      subgraph Nexus remote process
        RE[Remote entry: Host/Origin check, Bearer auth, workspace route]
        RG[Per-principal tool registry: read-only allowlist]
        EF[Eligibility filter + redaction]
        RT[Workspace runtime: search, structured, LSP, watcher, indexer]
      end
      WT[(Dedicated clone, read-only)]
      ST[(Dedicated storage volume)]
      OL[Ollama]
      LC[Local clients: stdio / managed loopback — unchanged]
      LW[(Developer worktrees + their .nexus)]
    end
    RC -- HTTPS over tailnet --> TS
    TS -- http://127.0.0.1:port --> RE
    RE --> RG --> EF --> RT
    RT --> WT
    RT --> ST
    RT --> OL
    LC --> LW
```

### 5.1 Modes

| Mode | Entry | Binding | Auth | Change |
| --- | --- | --- | --- | --- |
| Standalone | stdio | n/a | n/a | none |
| Managed Local | `http-bridge`, `--managed`, `nexus serve` | loopback, Host/Origin loopback | none | none |
| Managed Remote | new `nexus serve-remote --config <file>` (name is the builder's call) | loopback by default (§5.3) | Bearer per request | new, default disabled |

Remote mode is enabled only by running the dedicated command with a valid remote config. No environment variable,
`.nexus.json` key or flag on existing commands enables it. The legacy `--port` REST API is not part of the remote
entry, and remote mode starts no metrics HTTP server (§5.4); local modes keep their loopback-only metrics server.

### 5.2 Routes

| Route | Auth | Behaviour |
| --- | --- | --- |
| `POST /w/<workspaceId>/mcp` | Bearer | Streamable HTTP MCP (stateless, same as HTTP v2). |
| `GET /health` | none | `{ "status": "ok" }` only. |
| `GET /ready` | none | `ready` / `not_ready` with an enum reason code only (`STORAGE_UNAVAILABLE`, `INDEX_PENDING`, `SOURCE_MISMATCH`, `INDEX_MISMATCH`, `SOURCE_CHANGED`). |
| anything else | — | 404. Other methods on the MCP route: 405. |

The workspace id in the path is the explicit binding key. In the pilot exactly one id is configured; any other id
returns 404 with no fallback. This keeps the URL shape stable if multi-workspace routing is later approved, without
building it now.

### 5.3 Binding and transport

- Default bind is loopback. TLS and private reachability come from `tailscale serve` (HTTPS with a tailnet
  certificate) proxying to `127.0.0.1:<port>` in the same host or network namespace. Tailscale Funnel must be off.
- Because requests arrive through a proxy, the remote entry checks Host against the configured external hostname
  (for example `<node>.<tailnet>.ts.net`), not against loopback. Origin: rejected when present unless listed in an
  explicit allowlist (default empty; CLI clients do not send Origin).
- Owner decision: the pilot binds **only** to `127.0.0.1` behind `tailscale serve`. The remote config has no bind
  address field; a non-loopback bind and Tailscale Funnel are not permitted. `resolveLoopbackHost` is reused as is
  and not modified.
- Plain HTTP over a non-loopback hop is refused by policy: the documented deployment always terminates TLS before
  leaving the host.

### 5.4 Process, storage and runtime options

- One remote process = one workspace runtime = one writer, per the #297 writer-admission contract.
- Owner decision: the workspace is a **dedicated clone** (its `.git` is a directory; a worktree gitfile is
  rejected) used only by the remote process. Storage (`storage.rootDir`) lives on a dedicated writable area outside
  the clone. A local client opening the same storage fails closed through existing writer admission; it must not be
  worked around.
- F-003: the process runs under a dedicated UID (or equivalent restricted environment) with no access to developer
  HOME directories, other repositories or unneeded credentials. Startup refuses to run as UID 0, refuses if the
  clone is writable by the process, and refuses if any operator-listed probe path (`forbiddenPathProbes`, for
  example a developer HOME) is readable.
- Runtime-internal writes (watcher-driven indexing, embedding cache, DLQ, structured catalog) are the runtime's normal
  behaviour on its own storage and are not "tool side effects". The remote tool surface itself performs no writes.

**Configuration ownership.** The existing `loadConfig` precedence is environment > config file > default. In remote
mode:

- The runtime configuration comes only from `runtimeConfigPath` (outside the clone); the clone's own `.nexus.json`
  is never read.
- `serve-remote` refuses to start if any `NEXUS_*` variable is present in its environment, and calls `loadConfig`
  with an empty environment object. No environment variable can change remote runtime configuration.
- Forced overrides applied after loading: `storage.rootDir` / `metadataDbPath` / `vectorDbPath` under
  `storageRoot`; LSP disabled; `embeddingCache.shared.enabled = false`; `http.maxTopK` / `maxResultsLimit` from the
  remote limits.
- `loadConfig` is called with `transportMode: 'v2-http'`, so the existing `assertHttpV2Constraints` rejects external
  providers and any Ollama base URL whose resolved host is not loopback (the actual destination, not the provider
  name).

**Remote runtime options.** The remote command builds the runtime with `createRuntimeAssembly` (not
`NexusServerFactory.createRuntime`) so it can pass remote-only options and read the assembly's existing
`diagnostics`. New options are additive and default to today's local behaviour:

| Option (`RuntimeAssemblyDependencies`) | Remote value | Effect | Local default |
| --- | --- | --- | --- |
| `metricsHttp` | `'disabled'` | No `MetricsHttpServer`, no dashboard status endpoint, no metrics port file write, no aggregator `RegistrationClient`. In-memory metric collection may continue. | `'enabled'` (today: `metricsPort ?? 0` auto-assign) |
| `logRedactor` | redactor (§6.6) | Applied to every `onLog` message before it is written to `storageRoot/indexer.log` (and therefore to rotated `indexer.log.N`). | identity |
| `onSourceEvent` | latch callback | Called synchronously for every watcher-originated event, wired before the watcher starts. | absent |
| `watcherStartFailure` | `'fatal'` | Watcher start failure, including `EMFILE` / `ENOSPC`, rejects `initialize()`. | `'warn'` (today's non-fatal handling) |

Note: `metricsPort: undefined` does **not** disable metrics today (`src/server/index.ts` uses `metricsPort ?? 0`
and the assembly always passes a registry); hence the explicit option.

## 6. Authentication and authorisation contract

### 6.1 The authentication seam

A single asynchronous function boundary, shared by the design and the plan:

```ts
type RemotePrincipal = {
  readonly id: string;                         // token id, never the token
  readonly workspaces: ReadonlySet<string>;    // authorised workspace ids
  readonly tools: ReadonlySet<RemoteToolName>; // subset of the remote allowlist
  readonly notAfter?: Date;
};
type AuthResult = { readonly ok: true; readonly principal: RemotePrincipal } | { readonly ok: false };
type Authenticate = (authorization: string | undefined) => Promise<AuthResult>;
```

The pilot implements `Authenticate` with static tokens (internally synchronous, returned as a resolved promise). The
listener always `await`s it; a rejected promise or thrown error is treated as `{ ok: false }` (401). A future OAuth
implementation maps a verified JWT to the same `RemotePrincipal` and additionally serves Protected Resource Metadata
and `WWW-Authenticate: Bearer resource_metadata=...` challenges. No other abstraction is introduced now.

### 6.2 Static token rules

| Requirement | Contract |
| --- | --- |
| Entropy | 256 bits from a CSPRNG, encoded base64url, prefix `nxr_` so secret scanners can detect leaks. `serve-remote --generate-token` prints a token once with its hash line; issuing production tokens is an operator step requiring separate approval. |
| Path handling (F-004) | The remote config keeps `tokenFile` **as specified** (absolute). Containment ("outside the clone") is checked on `realpath(dirname(tokenFile))` against `realpath(workspace.root)`. The token loader opens the **specified** path, never a resolved one, so a symlink at the final component is detected. The parent directory must be owned by the process UID or root and must not be group/other writable. |
| File checks (F-004) | `lstat(specified)` must be a regular file (not a symlink); then `open(specified, O_RDONLY \| O_NOFOLLOW)`; `fstat` on that descriptor must be a regular file owned by the process UID with no group/other permission bits, and its `dev`/`ino` must equal the `lstat` result (otherwise the file was swapped between checks → refuse); content is read from the same descriptor. |
| Content checks (F-004) | Valid JSON `schemaVersion: 1`, at least one entry, unique ids, unique well-formed lowercase hex SHA-256 hashes, workspace ids that exist, tool subsets within the allowlist, valid `notAfter`, no unknown keys. Any failure = refuse to start. Error messages never contain hashes. |
| Injection | Eternal delivers the token file from its secret store. Never committed to Git, never in `.nexus.json`, never in environment variables. |
| Client side | The client reads the token from its own secret store / environment and sends `Authorization: Bearer <token>`. Client configuration is dotfiles-ai's responsibility (separately approved). |
| Per request | Every `POST /w/<id>/mcp` is authenticated; no session or cookie. SHA-256 of the presented token is compared with every stored hash using `timingSafeEqual` without early exit. |
| Revocation / rotation | Owner decision: restart-based only; no hot reload. Rotation: (1) add the new entry, (2) restart, (3) switch clients to the new token, (4) remove the old entry, (5) restart, (6) confirm the old token receives 401. Revocation = remove the entry and restart. Expired `notAfter` entries are rejected per request. |
| Logging | Tokens, hashes and the `Authorization` header are never logged. Only the token id appears in audit records. |

### 6.3 Authorisation order and source boundary (fail closed at every step)

1. Host/Origin check fails → 403, generic body.
2. Missing/malformed/unknown/expired token, or the authenticator rejects → 401, generic body,
   `WWW-Authenticate: Bearer`.
3. Workspace id not configured **or** not in `principal.workspaces` → 404 (identical response, no enumeration).
4. Workspace not ready (any `not_ready` reason in §5.2) → 503.
5. Tool not in `principal.tools ∩ remoteAllowlist` → never registered for this request, so `tools/list` omits it and
   `tools/call` returns the MCP unknown-tool error.
6. Path eligibility and returned-content provenance (below).

The remote boundary has two distinct checks (F-001 / F-002):

**(a) Path eligibility** — may this path be named at all? A project-relative path is eligible only if:

- lexically contained in the workspace root (existing `PathSanitizer.validateProjectRelative`);
- present as a regular blob (mode `100644` / `100755`) in the tree of the **approved commit** (§6.5); symlink
  (`120000`) and submodule (`160000`) entries are never eligible;
- not under any `.git` or `.nexus` segment, not `.nexus.json`, and its basename (case-insensitive) is not `.env` and
  does not start with `.env.` (`SECRET_IGNORE_PATHS`).

An ineligible path is `not_found` (`REMOTE_NOT_FOUND` to the client); this is an access decision, not a mismatch.

**(b) Source verification** — for an eligible path, the on-disk file must be a regular file reached without any
symlink (`lstat` is a regular file and `realpath` equals `<realRoot>/<path>`) whose bytes hash to the approved blob
id (Git blob hash). Verification happens before first use and is cached for the process lifetime because the source
is immutable by contract. For an eligible path, a **missing file, a symlink, a non-regular file, a realpath
difference or a hash difference is `mismatch`**: the readiness latches `SOURCE_MISMATCH` and the request fails
closed. Startup `verifyAll` fails on any `mismatch`, including missing approved files.

**(c) Returned-content provenance** — does each piece of returned source text come from the verified bytes? Every
source-text field in a remote response is compared with the verified bytes of its file before it is returned:

| Tool | Field(s) | Check against verified bytes |
| --- | --- | --- |
| `semantic_search`, `hybrid_search` | `chunk.content` (vector store), `snippet` | `chunk.content` must occur within lines `startLine..endLine`; `snippet` must equal lines `snippetStartLine..snippetEndLine` |
| `grep_search` | `lineText` | equals line `lineNumber` |
| `get_context` | `content` | equals lines `startLine..endLine` (or the deferred preview range) |
| `get_symbol_source`, `get_symbol_context` | returned source text | must occur in the verified bytes of the result's file |
| `get_file_outline` | none (source-free) | path eligibility and verification only |

A provenance failure in index-derived text (`chunk.content`) means the index disagrees with the approved source: the
item is not returned and the readiness latches `INDEX_MISMATCH`. A provenance failure in text read from disk means the
source changed: latch `SOURCE_MISMATCH`. This covers stale vector chunks and legacy vector rows without
`generationId` (which `SemanticSearch.filterByActiveGeneration` does not filter) without re-implementing search or
indexing. Existing guarantees are reused, not duplicated: the current `LocalContentStore` reads the on-disk file
directly (it stores no content), and structured retrieval already verifies the catalog `fileSha256` against current
bytes (`SymbolRetrievalService.verifySymbol`); the remote boundary adds only the link from "current bytes" to "approved
blob" plus the per-field comparison above. If a non-filesystem content store is introduced later, it must not be
used in remote mode unless the same provenance comparison applies to its output.

Application points: tools that take a path (`get_context`, `get_file_outline`) are authorised **before** the
underlying handler reads anything; provenance is checked after the handler returns. No forbidden source, index
result, path or snippet reaches the remote client. The filter is applied in the remote composition, not by changing
local handler behaviour. No automatic storage deletion or recovery is triggered by any mismatch.

### 6.4 Remote `index_status` projection

Returns only numeric counts, enum states, `lastIndexedAt`, structured-index enum status and a boolean
`hasError`/enum code. Omits `currentFile`, free-form `lastError`, `pluginHealth` details and shared-cache `reason`.

### 6.5 Committed content boundary and readiness (F-001)

Owner decision: the pilot supports `contentScope: "committed"` only. Any other value, including `"working-tree"`,
is a startup error; it is never enabled even if specified. Dynamic working-tree exposure is out of scope.

- The remote config pins `approvedCommit` (full 40-hex SHA-1 commit id) approved by the Owner. SHA-256 object-format
  repositories are refused in the pilot.
- The clone's source is read-only to the remote process (filesystem permissions or a read-only mount). Pull,
  checkout, or any source change while the service runs is forbidden by the operating contract (§8).
- The boundary is **not** the watcher or `git status`. It is: (1) the approved tree listing from
  `git ls-tree -r -z --full-tree <approvedCommit>`, (2) source verification (§6.3 b), (3) returned-content provenance
  (§6.3 c), and (4) the startup index consistency check. `HEAD == approvedCommit` and a clean `git status` are
  additional startup preconditions; the watcher is an additional tripwire.
- Index consistency check: every indexed file path (from `diagnostics.metadataStore.getAllFileNodes()`) is eligible
  and verifies `ok`, and its Merkle content hash equals the xxhash64 of the verified bytes (the same hash function the
  pipeline uses). Any mismatch → latch `INDEX_MISMATCH`. Chunk-level correctness is enforced per response by (c).
- Commit update procedure: stop the service → operator updates the clone to the newly Owner-approved commit and
  updates `approvedCommit` → restart → readiness reached → service resumes.

**Readiness sequence (RG-006).**

1. Readiness starts at `INDEX_PENDING`; the latch exists before the runtime is created.
2. The runtime is assembled with `onSourceEvent` (latch `SOURCE_CHANGED`) and `watcherStartFailure: 'fatal'`, so
   events during `initialize()` (including during startup reconciliation and initial indexing) are latched, and a
   watcher that cannot start makes startup fail.
3. After `initialize()` resolves, readiness polls every 1000 ms until **all** hold: `indexStats.lastIndexedAt !==
   null` and `indexStats.lastError === null`; `pipelineProgress.status === 'idle'`; `diagnostics.queueSnapshot()`
   has `size === 0`, `postScanSize === 0`, `postScanActive === false`; `diagnostics.pendingDrainCount() === 0`;
   the structured index state is not `building`, `failed` or `reindexRequired`; and
   `metadataStore.getFullRebuildRecovery?.()` returns `null`. Storage errors while polling → `STORAGE_UNAVAILABLE`.
4. The index consistency check runs; a source-event counter is captured before it and compared after it. Only if the
   check passes, the counter is unchanged and no latch is set does readiness become `ready`. A latch always wins over
   `markReady`.
5. In-flight requests: the tool wrapper re-checks readiness after the base handler returns and immediately before
   building the response; if latched, it returns `REMOTE_UNAVAILABLE` and discards the result. A response whose bytes
   are already being written cannot be recalled; this window is a residual risk.

**Git execution boundary.** Git is invoked as
`git --no-optional-locks -c core.fsmonitor=false -c core.hooksPath=/dev/null -c safe.directory=<root> -C <root> ...`
with environment `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_ATTR_NOSYSTEM=1`,
`GIT_NO_REPLACE_OBJECTS=1`, `GIT_TERMINAL_PROMPT=0` and a minimal `PATH`. Startup refuses if the clone's local config
contains any `include.*`, `includeIf.*`, `filter.*`, `core.fsmonitor` or `core.hooksPath` key. These measures reduce,
but do not prove the absence of, repository-configured command execution; the remaining trust assumption is that the
clone and its `.git` directory are created and owned by the operator (a plain `git clone` at the approved commit,
owned by a UID other than the service UID and read-only to it). This is consistent with the dedicated UID and
private storage deployment premise.

### 6.6 Errors, redaction, audit and limits

**Error layering (RG-004).**

- Local mode is unchanged: `registerV2Tools` keeps applying `withErrorCode` (message → `NEXUS_*`).
- Remote mode passes an explicit adapter option so `withErrorCode` is **not** applied to remote results; remote
  results already carry their final code.
- The remote wrapper classifies base errors itself: base `errorResult` has no `code`, so the wrapper calls the
  existing `classifyErrorMessage(structuredContent.message)` and maps the result: `NEXUS_INVALID_ARGUMENT` →
  `REMOTE_INVALID_ARGUMENT`; `NEXUS_CONTENT_NOT_FOUND`, `NEXUS_ACCESS_DENIED` → `REMOTE_NOT_FOUND`;
  `NEXUS_STORAGE_UNAVAILABLE`, `NEXUS_INDEXING_IN_PROGRESS`, `NEXUS_REQUEST_CANCELLED` → `REMOTE_UNAVAILABLE`;
  anything else → `REMOTE_INTERNAL`. Thrown errors → `REMOTE_INTERNAL`.
- Argument validation inside the adapter callback (the Zod `parse`) is caught through a second adapter option and
  returns `REMOTE_INVALID_ARGUMENT` with the fixed message.
- MCP protocol errors produced by the SDK before the callback (JSON-RPC errors, SDK input-schema validation, unknown
  tool) are returned as the SDK produces them. Their public contract: they contain only protocol/schema information and
  client-supplied values, never server-internal data; tests assert that no workspace root, storage root or HOME literal
  appears in them.
- Remote codes and fixed messages: `REMOTE_INVALID_ARGUMENT` "Invalid request.", `REMOTE_NOT_FOUND` "Not found."
  (missing and ineligible files alike), `REMOTE_UNAVAILABLE` "Service unavailable.", `REMOTE_INTERNAL` "Internal
  error.".

**Outputs.** A final scan rejects any successful result whose serialised form contains the literal workspace root,
storage root or HOME, or in which any `filePath` / `path` field is absolute; such a result becomes
`REMOTE_INTERNAL`. Absolute-path-like strings inside source text (for example `"/etc/hosts"` in code) are legitimate
content and are not rejected. A result larger than `maxResponseBytes` becomes `REMOTE_INVALID_ARGUMENT` (never
truncated).

**Logging boundary (RG-005, F-003).** All log sinks Nexus manages are covered:

- process stdout/stderr (runtime `console.*` output and dependency output on those streams) pass through a redacting
  writer;
- the runtime file log `storageRoot/indexer.log` and its rotations receive messages through `logRedactor` (§5.4);
- the redactor replaces the workspace root, storage root and HOME with `<workspace>`, `<storage>`, `<home>` and masks
  `nxr_` tokens and `Bearer` credentials. The `Authorization` header is never logged by Nexus code.
- Local logging behaviour is unchanged. Output written by a dependency directly to another file descriptor or file is
  outside this boundary (residual risk).

**Audit record** per request: timestamp, token id, workspace id, tool name, outcome code, duration, result count.
`workspaceId` is the configured id when the request matched it, otherwise `null` (the path segment is never copied).
`tool` is a name from `REMOTE_TOOL_ALLOWLIST` when the parsed JSON-RPC `tools/call` names one, `'(unknown)'` for any
other value, and `null` when no tool call is present. No arguments, query text, snippets, paths, tokens or headers.

**Limits (F-003), three layers.**

- Before authentication: `server.maxConnections`, `headersTimeout`, `requestTimeout`, `maxHeaderSize`, and a request
  body cap checked on `content-length` and while streaming (`413`).
- Global processing: a cap on concurrently executing MCP requests (`503` when full).
- After authentication: a per-principal concurrent-request cap (`429`), the existing `topK` / `maxResults` caps (the
  remote config may lower them), a per-tool timeout and the response size cap.
- Timeout semantics: on timeout the wrapper returns `REMOTE_UNAVAILABLE` at once and discards any late result. The
  abort signal is passed to the base handler but stopping is best-effort (for example an in-flight Ollama request may
  continue until its own timeout). Global and per-principal slots are released only when the base handler's promise
  settles, not when the response is sent, so abandoned backend work still counts against the caps.

## 7. Remote tool allowlist

Decided from handlers, arguments and side effects, not names or annotations.

| Tool | Handler behaviour | Side effects | Remote |
| --- | --- | --- | --- |
| `semantic_search` | vector search; embeds query via configured provider | provider call (local Ollama), metrics | Allow + eligibility filter on results |
| `grep_search` | ripgrep in root, validated globs, default ignore/hidden rules | child process | Allow + eligibility filter on matches |
| `hybrid_search` | semantic + grep; reads file content for snippets | provider call, child process | Allow + eligibility filter |
| `get_context` | reads any file under root | none | Allow **only** with eligibility filter (blocking prerequisite) |
| `get_file_outline` | structured catalog + current-source check | none | Allow + eligibility filter |
| `get_symbol_source` / `get_symbol_context` | catalog lookup + exact source verification | none | Allow + eligibility filter on resolved file |
| `get_definition` / `get_references` / `get_implementations` | live LSP; target + result paths validated project-relative | spawns approved language server, in-memory document sync | **Excluded from the pilot** (Owner decision); not registered and LSP is disabled in the remote runtime |
| `index_status` | store and pipeline statistics | none | Allow via sanitised projection (§6.4) |
| `reindex` | rebuilds index | mutates storage | **Deny** (never registered) |
| REST API, metrics, dashboard endpoints | — | — | Not exposed |

Remote config may narrow the allowlist per token; it cannot widen it beyond this table.

## 8. Eternal integration contract (v1)

Nexus provides; Eternal consumes.

| Item | Contract |
| --- | --- |
| Artifact | A pinned Nexus release version (npm package) or full commit SHA. No automatic rollout on upstream release. |
| Runtime prerequisites | Node.js ≥ 24, ripgrep, Git, an Ollama endpoint whose **actual destination** is loopback (validated by the existing `assertHttpV2Constraints`, F-003). External embedding providers or a non-loopback Ollama URL cause startup failure. |
| Command | `nexus serve-remote --config <path>`. Exits non-zero on any invalid config, any `NEXUS_*` environment variable present, insecure token file, external provider, failed process/source/clone/Git-config precondition, watcher start failure, or failed writer admission. |
| Environment | No `NEXUS_*` variables. `HOME` set to a private directory of the service UID. Git runs with system/global config disabled (§6.5). |
| Remote config (non-secret) | `schemaVersion: 1`, `workspace` (`id`, `root`, `approvedCommit`, `contentScope: "committed"`), `runtimeConfigPath`, `storageRoot`, `listen.port`, `externalHost`, `allowedOrigins` (default empty), `tokenFile`, optional lower `limits`, optional `forbiddenPathProbes`. Unknown keys are rejected. All paths except `workspace.root` must be outside the clone. |
| Secrets | Token file only, injected by Eternal from its secret store: a regular file (not a symlink) owned by the service UID with no group/other permissions, in a directory owned by the service UID or root that is not group/other writable, outside the clone. |
| Filesystem | Dedicated clone created by a plain `git clone` at the approved commit, owned by a UID other than the service UID and read-only to it; local Git config without `include*`, `filter.*`, `core.fsmonitor`, `core.hooksPath`. Storage root on a dedicated writable area owned by the service UID. The #297 coordination root must be writable and private to the service user. The service UID has no access to developer HOME directories, other repositories or unneeded credentials. |
| Operating contract | While running: no pull, checkout, fetch-and-reset or any source change in the clone. Commit update = stop → update clone to the Owner-approved commit and set `approvedCommit` → restart → wait for `ready`. |
| Network | Private network only. Tailscale node with tailnet ACL limiting which devices reach the HTTPS port, `tailscale serve` to `127.0.0.1:<port>`, Funnel disabled. No non-loopback bind, Cloudflare Tunnel or public ingress in this contract version. |
| Health | `GET /health` (liveness), `GET /ready` (readiness with enum reason). Remote mode starts no metrics HTTP server, writes no metrics port file and does not register with the aggregator. |
| Persistence / recovery | Index storage is derived data; back-up not required. Recovery by deleting the storage area and reindexing is a **manual operation that requires Owner approval** (F-004); it is never automatic. Token file is recovered from the secret store. Workspace content is recovered from Git at the approved commit. |
| Upgrade / rollback | Pin, deploy, verify `ready`. Rolling back across an index schema change may require deleting storage and reindexing; release notes state this. |
| Logs | Audit records on stdout/stderr as structured lines; no tokens, paths or source text. `storageRoot/indexer.log*` is redacted the same way and stays in private storage. Retention is Eternal's policy. |
| Cost | Nexus requires no paid service, but this document does **not** establish cost-policy compliance (F-004). Tailscale plan eligibility and every dependency must be verified by Eternal against `policies/cost-policy.yaml` before any provisioning; unknown billing fails closed. |

Eternal responsibilities: private network configuration, deployment of the pinned artifact, secret storage and
injection, persistent volumes, resource limits, monitoring and recovery, version pinning, cost-policy compliance.
Nexus responsibilities: everything in §5–§7, startup validation and fail-closed behaviour.

## 9. Minimal pilot

- Automated tests use synthetic fixtures only. Real-repository pilot candidate: MarkView, as a dedicated clone on
  the home PC; its approved commit and exposure permission are confirmed separately before any real operation.
- One remote process, one workspace id, `contentScope: "committed"`, LSP navigation excluded.
- One or two tokens (one per client device), each authorised for that workspace and the allowlist.
- Clients: Claude Code and OpenCode on another machine over the tailnet.
- Success = the clients can run the allowlisted tools and get the same results a local client gets on the same
  commit; every denial case in §10 behaves as specified; local modes are unaffected.
- Out of pilot: second workspace, OAuth, public endpoint, ChatGPT, dashboard, shared embedding cache.

## 10. Minimal verification plan (for the implementation stage)

Automated (must pass before any exposure):

1. Authentication: missing, malformed, unknown, expired, revoked token → 401; valid token → passes; constant-time
   comparison used; token never appears in logs (log capture assertion).
2. Routing: unknown workspace id and unauthorised workspace id return identical 404; no fallback to any other root.
3. Tool registry: `tools/list` equals the expected allowlist per token; `reindex` call → unknown tool.
4. Eligibility: for every content tool, `.env`, `.env.local`, `.git/config`, storage files, Nexus config, a gitignored
   file, an untracked file (committed scope) and a symlink escaping the root are denied or dropped.
4a. Provenance: a stale vector chunk (metadata hash valid), a legacy vector row without `generationId` containing
   non-approved text, and a disk read differing from the approved blob are never returned and latch the readiness;
   an approved file that is missing or replaced by a symlink or non-regular file yields `SOURCE_MISMATCH`.
5. Isolation: fixture with the dedicated clone, a sibling worktree of the same repository and an unrelated repository;
   no result, error or status contains a sibling or unrelated path.
6. Committed boundary: `HEAD` ≠ `approvedCommit`, dirty tree, worktree gitfile, forbidden local Git config keys,
   on-disk bytes differing from the approved blob (with `git status` stat cache fooled), index entries not matching
   verified content, and a watcher change while running all yield `not_ready` or refusal, and the latch holds until
   restart.
6a. Readiness: a source change during `initialize()`, during the consistency check and during an in-flight tool
   call all latch and prevent disclosure; watcher start failure (`EMFILE` / `ENOSPC`) fails startup; idle progress
   with pending queue/drain work is not ready.
7. Startup refusal: external provider or non-loopback Ollama URL, `contentScope` other than `committed`, token file
   that is a symlink / wrong owner / group-or-other readable / malformed / duplicate ids or hashes / unknown
   workspace or tool, missing config, unknown config keys, paths inside the clone (including via a symlinked parent),
   a config whose `tokenFile` is a symlink (full `serve-remote` startup, no listener), any `NEXUS_*` variable, UID 0,
   writable clone, readable `forbiddenPathProbes`, writer admission conflict.
7a. Rotation: after the documented rotation procedure the old token receives 401 and the new token succeeds.
7b. Limits: oversized body → 413 before authentication; global cap → 503; per-principal cap → 429.
7c. Logs: stdout/stderr, `indexer.log` and its rotations in remote mode contain no workspace root, storage root, HOME
   or token; arbitrary tool names or workspace ids in requests cannot inject text into audit records.
7d. Metrics: remote mode starts no metrics HTTP server, writes no port file and does not register with the aggregator;
   local mode keeps automatic metrics port assignment.
7e. Errors: base errors without a code map to the right remote code; `REMOTE_NOT_FOUND` and `REMOTE_INVALID_ARGUMENT`
   survive the complete MCP transport; invalid arguments disclose no internal data; local `NEXUS_*` codes unchanged.
8. Redaction: errors and `index_status` contain no absolute paths, including non-`/home` roots such as `/srv/x`.
9. Host/Origin: wrong Host → 403; any Origin not allowlisted → 403.
10. Local compatibility: existing stdio, http-bridge, managed and `nexus serve` test suites pass unchanged; existing
    loopback-rejection tests still fail closed.

Manual (only in an Owner-approved environment, after the above): Claude Code and OpenCode connect over `tailscale
serve`; token rotation by restart; process kill and restart leaves storage consistent.

## 11. Residual risks

- A static Bearer token is a bearer credential: theft grants access until rotation. Identity is per token, not per
  person.
- Compromise of a tailnet device that holds a token gives that token's access; tailnet ACLs reduce but do not remove
  this.
- The network-facing listener shares a process with the storage writer and the language server parent; a defect in
  the remote path affects that runtime (not local developer worktrees, which use separate storage).
- Read-only source and the no-change operating contract are enforced by the deployment, not by Nexus; Nexus
  detects violations (blob verification, watcher tripwire) but verification results are cached per file, so a
  change that bypasses the watcher after first verification is only caught by the latch or a restart.
- Provenance for `chunk.content` checks that the text occurs within the stated line range of the approved bytes;
  it does not prove the vector embedding itself was computed from that text (ranking may be stale, content cannot be).
- Whether existing index reconciliation already guarantees every payload is not established; the remote provenance
  check is defined so that it does not depend on it. This does not imply such inconsistency has occurred.
- A response whose bytes are already being written when a latch occurs cannot be recalled.
- Abort signals are best-effort: backend work (for example an Ollama request) may continue after a timeout; caps count
  it until it settles.
- Git hardening reduces but does not prove the absence of repository-configured command execution; the clone is
  trusted as operator-created.
- Log redaction covers stdout/stderr and `indexer.log*`; a dependency writing directly to another file descriptor or
  file is not covered.
- `forbiddenPathProbes` checks only the paths the operator lists; it does not prove general isolation.
- ripgrep regex cost and large responses are bounded by caps and timeouts, not by per-token quotas.
- Client support for custom headers with secret expansion in Claude Code and OpenCode remote MCP configs is assumed
  and must be verified by dotfiles-ai before rollout.
- Gitdir path resolution and coordination-root behaviour inside containers are unverified.
- Nothing in this document proves deployability, authentication strength in operation, or cost behaviour.

## 12. Human Owner Checkpoint

Decided by the Owner on 2026-12-10:

1. Design approved (APPROVE_WITH_NOTES) as the basis for the implementation plan.
2. LSP navigation excluded from the initial pilot.
3. Token revocation/rotation by restart; no hot reload.
4. Loopback + `tailscale serve` only; no non-loopback bind, no Funnel.
5. Dedicated clone, not a worktree.
6. Automated tests use synthetic fixtures; MarkView is the real pilot candidate, commit and exposure permission to be
   confirmed separately.
7. `committed` scope only; `working-tree` is not approved and is never enabled.
8. No existing issue updates in this work.

Still open (require separate approval): start of implementation; MarkView approved commit and exposure permission;
production token issuance; Tailscale configuration; deployment and exposure; cost-policy eligibility; any future
OAuth, multi-workspace, LSP or working-tree scope.

## 13. Calls made in this design (for Owner review)

- Workspace id in the URL path as the explicit binding key; 404 for both unknown and unauthorised.
- Token file holds SHA-256 hashes, not plaintext; tokens are not passed through environment variables.
- Registering a workspace at an approved commit grants that commit's content (including unpushed commits).
- Readiness latches to `not_ready` on any source/index mismatch until restart.
- `/health` and `/ready` are unauthenticated but disclose only status enums.
- Storage outside the clone; clone read-only to the service UID.
- Audit logs exclude arguments and query text.
- Command name `serve-remote`.
- Remote forces LSP and shared embedding cache off and disables the metrics HTTP server explicitly.
- Remote refuses any `NEXUS_*` environment variable instead of maintaining an allow-list.
- Provenance failures in index text latch `INDEX_MISMATCH`; in disk text latch `SOURCE_MISMATCH`.
- Concurrency slots are held until the base handler settles.
- Missing and ineligible files share `REMOTE_NOT_FOUND`.

## 14. Owner notes incorporated (2026-12-10)

| Note | Where |
| --- | --- |
| F-001 Committed content boundary | §5.4, §6.5, §8 operating contract, §10 item 6 |
| F-002 File eligibility boundary | §6.3 eligibility filter and application points, §10 items 4–5 |
| F-003 Process and disclosure boundary | §5.4 process, §6.6, §8 runtime prerequisites / filesystem, §10 items 7, 7b, 7c |
| F-004 Token and recovery contract | §6.2, §8 persistence / cost, §10 item 7a |

Review-gate remediation (2026-12-10): RG-001 §6.3 (a)(b)(c), §6.5, §10 4a; RG-002 §6.2 path handling, §10 item 7;
RG-003 §5.4 runtime options, §8 health, §10 7d; RG-004 §6.6 error layering, §10 7e; RG-005 §5.4, §6.6 logging and
audit, §10 7c; RG-006 §5.4 runtime options, §6.5 readiness sequence, §10 6a; RG-007 §6.1.
