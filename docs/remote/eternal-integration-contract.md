# Eternal Integration Contract (Managed Remote pilot, v1)

This document is the contract between Nexus and the Eternal deployment for the Managed Remote pilot (#389). Nexus
provides the `serve-remote` command and its fail-closed checks; Eternal provides the private network, the deployment,
secrets and volumes. Architecture invariants are in [SPEC.md §15](../../SPEC.md#15-managed-remote-pilot).

The pilot serves **one workspace at one Owner-approved commit**, read-only, over a private network with static
Bearer tokens. Local modes (`nexus serve`, stdio, the HTTP bridge) are unchanged and unaffected.

## Command

```bash
nexus serve-remote --config <path>
nexus serve-remote --generate-token
```

- `--config <path>` starts the server. The config file must be outside the workspace clone.
- `--generate-token` prints a new token (`nxr_…`) and its `sha256`, then exits. Store only the `sha256` in the token
  file; deliver the token to the client through a secret store.
- The listener binds only to `127.0.0.1:<listen.port>`. There is no flag for another bind address.
- On success it prints `nexus serve-remote listening on 127.0.0.1:<port>`. `SIGINT`/`SIGTERM` close the listener and
  the runtime and exit `0`.

**Exit conditions.** Startup exits non-zero with `Error: serve-remote <check> check failed: <reason>` when any of
these fail: the remote config (unknown keys, invalid values, paths inside the clone); any `NEXUS_*` environment
variable; `LANCEDB_LOG` not set to `off`; running as UID 0; a clone writable by the service user; a readable `forbiddenPathProbes` entry; clone
preconditions (`.git` directory, SHA-1 object format, forbidden local Git config keys, `HEAD == approvedCommit`,
clean status); an approved file missing or not matching its blob id; an insecure token file; an embedding provider
that is not local or an Ollama URL that does not resolve to loopback; the storage binding; storage ownership or
writer admission; a watcher that cannot start. A lost writer lease exits `75`.

## Remote config

Example: [remote-config.example.json](remote-config.example.json). `__BASE__` and `__APPROVED_COMMIT__` are
placeholders. Unknown keys are rejected.

| Key | Meaning |
| --- | --- |
| `schemaVersion` | `1` |
| `workspace.id` | Lowercase id (`[a-z0-9][a-z0-9-]{0,62}`); the MCP route is `/w/<id>/mcp` |
| `workspace.root` | Absolute path of the dedicated clone |
| `workspace.approvedCommit` | Full 40-hex SHA-1 commit id approved by the Owner |
| `workspace.contentScope` | Only `"committed"`; any other value is a startup error |
| `runtimeConfigPath` | Nexus runtime config (embedding provider and so on), outside the clone |
| `storageRoot` | Dedicated private storage directory, outside the clone |
| `listen.port` | Loopback port |
| `externalHost` | Bare hostname clients use (for example the Tailscale name); other `Host` headers get `403` |
| `allowedOrigins` | Browser origins allowed in `Origin`; default empty (no browser access) |
| `tokenFile` | Token file path, outside the clone, used exactly as specified (never resolved) |
| `limits` | Optional; each value may only lower the built-in default |
| `forbiddenPathProbes` | Optional absolute paths the service user must not be able to read |

Built-in limit defaults: `maxBodyBytes` 1048576, `maxConnections` 32, `headersTimeoutMs` 10000,
`requestTimeoutMs` 60000, `maxConcurrentRequests` 16, `perPrincipalConcurrency` 4, `toolTimeoutMs` 30000,
`maxResponseBytes` 4194304, `maxTopK` 50, `maxResults` 200.

## Environment

- No `NEXUS_*` variables. Their presence refuses startup, so the runtime config file is the only runtime input.
- `HOME` is a private directory of the service UID. Developer HOME directories, other repositories and unneeded
  credentials are not accessible to the service UID.
- `LANCEDB_LOG=off` is required. LanceDB's native logger writes to the process's stderr descriptor directly, so its
  output (which includes storage paths) cannot be redacted; it is configured when the native module loads, so only
  the deployment environment can turn it off.
- Git runs with system and global config disabled, hooks and fsmonitor off, and replace objects ignored. The `git`
  executable is the first one found in an absolute `PATH` entry whose directory, real directory and real file are
  not writable by the service user; relative entries are ignored, and git runs with `PATH` fixed to its directory.
- Run as a dedicated, non-root UID.

## Filesystem

**Clone.** Create the clone with a plain `git clone`, check out the approved commit, and make it owned by a UID other
than the service UID and read-only to it. Local Git config must not contain `include.*`, `includeIf.*`, `filter.*`,
`core.fsmonitor` or `core.hooksPath`. The status must be clean.

**Worktree witness directory.** Nexus storage ownership (#297) publishes a worktree witness at
`<clone>/.nexus/worktree-witness` whenever storage lives outside the worktree. Provision `<clone>/.nexus/` as a
directory owned by the service UID with mode `0700`, and add `.nexus/` to `<clone>/.git/info/exclude` so the status
stays clean. The clone root and every tracked file stay read-only; `.nexus` is never indexed or served. Without this
directory, startup fails closed with `storage ownership incarnation_mismatch`.

**Storage.** `storageRoot` is a dedicated directory owned by the service UID. On first start Nexus writes
`storageRoot/remote-binding.json` (mode `0600`), which binds the storage to `workspace.id` and `approvedCommit`, and
keeps its index in `storageRoot/runtime/`. A non-empty `storageRoot` without the marker, or a marker for another
workspace or commit, refuses startup. Nexus never deletes storage automatically. The #297 coordination root must be
writable and private to the service user.

**Token file.** Example: [token-file.example.json](token-file.example.json) (dummy hashes only). The file must be a
regular file (not a symlink) owned by the service UID with no group/other permissions, in a directory owned by the
service UID or root that is not group/other writable, outside the clone. Each entry has `id`, `sha256`,
`workspaces`, and optionally `tools` (a subset of the remote allowlist) and `notAfter` (ISO 8601). Tokens are read
once at startup.

## Health and readiness

- `GET /health` → `200 {"status":"ok"}` while the process runs.
- `GET /ready` → `200 {"status":"ready"}`, or `503 {"status":"not_ready","reason":<reason>}`.

| Reason | Meaning |
| --- | --- |
| `INDEX_PENDING` | Initial indexing or the consistency check has not finished |
| `STORAGE_UNAVAILABLE` | Storage errors while checking readiness |
| `SOURCE_MISMATCH` | A served file no longer matches the approved blob (latched) |
| `INDEX_MISMATCH` | Indexed content does not match the approved tree (latched) |
| `SOURCE_CHANGED` | The watcher saw a filesystem event in the clone (latched) |

Readiness sequence: readiness starts at `INDEX_PENDING`; the runtime initialises with the source-change tripwire
armed; readiness is polled until indexing is idle and settled; then every indexed file is checked against the
approved tree. Only then does it become `ready`. After that, every approved file is re-checked every 5 seconds
(one `lstat` per unchanged file; a changed file is compared byte for byte), so a change the watcher misses still
latches `SOURCE_MISMATCH`. Latched reasons are permanent until restart; MCP requests get `503` while not ready.

Source verification compares the worktree bytes with the approved blob read from the clone's object store
(`git cat-file --batch`), not with a SHA-1 of the worktree bytes. Verified files are reused only while their
device, inode, size, mode, mtime and ctime are unchanged.

## Operating contract

- While running: no pull, checkout, fetch-and-reset or any other change in the clone.
- Commit update: stop the service → update the clone to the newly Owner-approved commit and set `approvedCommit` →
  restore read-only permissions → restart → wait for `ready`. Because the storage binding records the commit, a
  commit update needs a fresh `storageRoot` (see recovery).
- Storage recovery (deleting `storageRoot` and reindexing) is a manual operation that requires Owner approval. It is
  never automatic.

## Token rotation

1. Generate a token with `nexus serve-remote --generate-token` and add its `sha256` as a new entry.
2. Restart the service, deliver the new token to the client, and confirm the client works.
3. Remove the old entry and restart again.
4. Confirm the old token now receives `401`.

## Network (reference topology)

Private network only: a Tailscale node with a tailnet ACL limiting which devices reach the HTTPS port, and
`tailscale serve` forwarding to `127.0.0.1:<listen.port>`. Funnel stays disabled. Set `externalHost` to the node's
Tailscale name. Non-loopback binds, Cloudflare Tunnel and public ingress are not part of this contract version.

## Tools and errors

Remote clients see only the read-only allowlist (`semantic_search`, `grep_search`, `hybrid_search`, `get_context`,
`get_file_outline`, `get_symbol_source`, `get_symbol_context`, `index_status`), further limited by each token's
`tools`. `reindex` and LSP navigation are never exposed. Paths are workspace-relative. Errors use only
`REMOTE_INVALID_ARGUMENT`, `REMOTE_NOT_FOUND`, `REMOTE_UNAVAILABLE` and `REMOTE_INTERNAL`. See
[docs/mcp-tools.md](../mcp-tools.md#remote-pilot-exposure).

## Logging and metrics

- One structured audit line per MCP request on stderr: `at`, `tokenId`, `workspaceId`, `tool`, `outcome`,
  `durationMs`. No tokens, paths or source text.
- stdout, stderr and `storageRoot/runtime/indexer.log*` are redacted (workspace root, storage root, HOME and token
  patterns are masked). LanceDB's native log is disabled with `LANCEDB_LOG=off` (required). Logs stay in private storage; retention is Eternal's policy.
- Remote mode starts no metrics HTTP server, writes no metrics port file and does not register with the aggregator.

## Responsibilities

- **Eternal:** private network configuration, deployment of a pinned Nexus artifact (release version or full commit
  SHA, no automatic rollout), secret storage and injection, persistent volumes, resource limits, monitoring,
  recovery and cost-policy compliance.
- **Nexus:** startup validation, the committed-content boundary, authentication and authorisation, response
  provenance checks, redaction, limits and fail-closed behaviour.

## Cost

Nexus requires no paid service, but this document does **not** establish cost-policy compliance. Tailscale plan
eligibility and every dependency must be verified by Eternal against its cost policy before any provisioning;
unknown billing fails closed.

## Residual risks

- A static Bearer token grants access until rotation; identity is per token, not per person.
- A compromised tailnet device holding a token has that token's access; ACLs reduce but do not remove this.
- The listener shares a process with the storage writer; a defect in the remote path affects that runtime.
- Read-only source is enforced by the deployment; Nexus detects violations (byte comparison with the object store,
  watcher tripwire, a 5-second sweep). The watcher drops events for the same file within 5 ms, and a change made
  between sweeps can be served until the next sweep or the next request-time check; a change that preserves size,
  mode, mtime and ctime (which needs privileges beyond the service user) is not re-read from a cached file.
- The approved tree and blob contents are trusted from the clone's object store (operator-created, read-only);
  approved blobs are read in one `git cat-file --batch` call limited to 256 MiB of output, so a larger approved tree
  refuses startup.
- Provenance checks prove returned text matches the approved bytes, not that the embedding came from that text.
- A response already being written when a latch occurs cannot be recalled.
- Timeouts are best-effort; backend work may continue until it settles.
- Git hardening reduces, but does not prove the absence of, repository-configured command execution.
- Redaction covers stdout, stderr and `indexer.log*` only; LanceDB's native log is off. Another native dependency
  writing to a file descriptor directly would not be covered.
- `forbiddenPathProbes` checks only the listed paths; it does not prove isolation.
- The `<clone>/.nexus/` witness directory is the one writable directory inside the clone. It is excluded from the
  approved source set and ignored by the watcher, so writes there are not guaranteed to latch `SOURCE_CHANGED`. Nexus
  writes the witness only during startup admission; approved tracked files remain subject to source verification.
- Client support for secret-expanded custom headers in remote MCP configs must be verified before rollout.
- Nothing in this document proves deployability, authentication strength in operation, or cost behaviour.
