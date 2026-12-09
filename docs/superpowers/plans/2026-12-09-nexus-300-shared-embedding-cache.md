# Nexus #300 Shared Immutable Embedding Cache Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Product implementation NOT APPROVED. Do not start until the Human Owner approves this plan and
the design decisions D-1 … D-6.

**Goal:** Opt-in, repository-scoped, insert-only SQLite tier that lets sibling Git worktrees reuse compatible
embedding vectors without sharing any mutable worktree state.

**Architecture:** A shared read-through tier (L3) sits between local L2 and the provider. Shared hits are written
through to L1 and local L2 (which stays the integrity-preflight authority); fresh vectors are published after the
local write. All shared failures degrade to today's L1 → L2 → provider path.

**Tech Stack:** TypeScript, Node.js ≥ 24, better-sqlite3, Vitest, prom-client.

**Spec:** [docs/superpowers/specs/2026-12-09-nexus-300-shared-embedding-cache-design.md](../specs/2026-12-09-nexus-300-shared-embedding-cache-design.md)

## Global Constraints

- Cache identity unchanged: `createEmbeddingCacheIdentity` and `embedding:v1:<fp>:<sha256(contentHash)>`.
- Default `enabled: false`; default root `${XDG_CACHE_HOME:-$HOME/.cache}/nexus/shared-embeddings-v1`.
- Defaults: `maxBytes` 2147483648 (min 67108864), `maxUnusedDays` 90 (min 1), `busy_timeout` 250 ms.
- Batches: lookup ≤ 500 keys/statement; publish/touch ≤ 256 rows/transaction; GC ≤ 2,000 rows/transaction;
  GC at most once per 60 s per runtime, down to ≤ 90% of `maxBytes`.
- Encoding `f32le`; digest `sha256(cache_key ‖ 0x00 ‖ 'f32le' ‖ dims(u32le) ‖ vector)`.
- Directory 0700, files 0600, owner uid, no symlinked components, no network/userspace filesystem.
- No repository path, file path, key or secret in logs or metric labels.
- With the feature disabled, behaviour and on-disk state are identical to today.
- Commit messages: Conventional Commits in Japanese. Never commit to `master`; never commit `.nexus/` or reports.

## Review Focus

- `projectRoot` is a subdirectory of a repository (monorepo package): scope resolves to the repository's common
  dir, not `not_git` (Task 2 test `resolves scope from a nested project root`).
- Shared directory removed while a runtime is active: indexing completes; tier ends `degraded` or stays usable,
  never throws into the pipeline (Task 5 test `survives removal of the store directory`).
- `storage.vectorDbPath = "memory://"`: overlap check ignores non-filesystem targets instead of rejecting
  (Task 3 test `ignores memory vector storage in overlap checks`).
- Integrity recovery in progress: no shared lookup, publish or write-through (Task 6 test
  `bypasses the shared tier during integrity recovery`).
- `NEXUS_SHARED_EMBEDDING_CACHE=yes`, `on` or `enabled`: rejected as a configuration error with the accepted values
  named, not silently treated as false (Task 1 test `rejects non-boolean env values`). Accepted values follow the
  existing `asBoolean` contract (`true`/`false`/`1`/`0`, case-insensitive); an empty value means unspecified
  (implementation ruling, Task 1).

---

### Task 1: Configuration

**Files:**

- Modify: `src/types/index.ts` (add types; `Config` near line 252)
- Modify: `src/config/index.ts` (defaults ~line 104, merge ~line 143, validators)
- Modify: `docs/configuration.md`
- Test: `tests/unit/config/index.test.ts`

**Interfaces:**

- Produces:
  - `interface SharedEmbeddingCacheConfig { enabled: boolean; directory: string | null; maxBytes: number; maxUnusedDays: number }`
  - `Config.embeddingCache?: { shared: SharedEmbeddingCacheConfig }` (optional so existing `Config` literals stay valid; absent ≡ disabled)
  - `export const DEFAULT_SHARED_EMBEDDING_CACHE: Readonly<SharedEmbeddingCacheConfig>`

- [ ] **Step 1: Write failing tests** in `tests/unit/config/index.test.ts`:
  - `defaults shared embedding cache to disabled` → `config.embeddingCache?.shared` equals `{ enabled: false, directory: null, maxBytes: 2147483648, maxUnusedDays: 90 }`.
  - `reads embeddingCache.shared from .nexus.json` (enabled true, directory `/abs/dir`, maxBytes 67108864, maxUnusedDays 7).
  - `env overrides file for shared cache` (`NEXUS_SHARED_EMBEDDING_CACHE=false`, `_DIR`, `_MAX_BYTES`).
  - `rejects non-boolean env values` for `yes`, `on`, `enabled` → throws message containing `true` and `false`;
    `TRUE` and `1` are accepted (implementation ruling: same contract as `NEXUS_PACKAGE_MODE`).
  - `rejects relative directory, maxBytes < 67108864 and maxUnusedDays < 1`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/config/index.test.ts` — expect the new tests to FAIL.
- [ ] **Step 3: Implement** types, defaults, `validateSharedEmbeddingCache(fileValue: unknown)` and env parsing in
  `src/config/index.ts`, following the existing `as*`/`validate*` precedence (env → file → default). Document the
  keys and variables in `docs/configuration.md` (opt-in, Ollama recommendation, manual deletion of the directory).
- [ ] **Step 4: Run** the config tests and `npx tsc --noEmit` — PASS.
- [ ] **Step 5: Commit** `feat(config): 共有Embedding Cacheのopt-in設定を追加`

### Task 2: Repository scope resolver

**Files:**

- Create: `src/storage/shared-embedding/repository-scope.ts`
- Test: `tests/unit/storage/shared-embedding/repository-scope.test.ts`

**Interfaces:**

- Produces:
  - `type RepositoryScope = { status: 'available'; commonDir: string; repositoryId: string } | { status: 'unavailable'; reason: 'not_git' | 'malformed_git_file' | 'missing_common_dir' | 'resolution_failed' }`
  - `resolveRepositoryScope(projectRoot: string): Promise<RepositoryScope>`

- [ ] **Step 1: Write failing tests** using temp directories (no `git` binary required except one optional real-worktree case reusing `createDisposableWorktreeSet` from `tests/benchmarks/performance/git-fixture.ts`):
  - `resolves a primary repository` (`.git/` directory) → `commonDir` = realpath of `.git`.
  - `resolves a linked worktree` (`.git` file `gitdir: ../repo/.git/worktrees/wt`, `commondir` = `../..`) → same `repositoryId` as primary.
  - `resolves scope from a nested project root` (`repo/packages/a` as projectRoot) → available, same id.
  - `returns not_git outside any repository`; `malformed_git_file` for a `.git` file without `gitdir:`; `missing_common_dir` when the target is absent.
  - `repositoryId` equals `sha256("nexus-shared-embedding-scope-v1\0" + commonDir)` (hex).
- [ ] **Step 2: Run** `npx vitest run tests/unit/storage/shared-embedding/repository-scope.test.ts` — FAIL.
- [ ] **Step 3: Implement** per design §5.1 with `fs/promises` (`lstat`, `readFile`, `realpath`); walk upward to the filesystem root; any unexpected error → `resolution_failed`.
- [ ] **Step 4: Run** the test — PASS.
- [ ] **Step 5: Commit** `feat(storage): 共有CacheのGit Repository Scope解決を追加`

### Task 3: Location and path safety

**Files:**

- Modify: `src/server/storage-ownership/claims.ts` (export existing checks without behaviour change)
- Create: `src/storage/shared-embedding/location.ts`
- Test: `tests/unit/storage/shared-embedding/location.test.ts`; existing `tests/unit/server/storage-ownership-*.test.ts` must stay green

**Interfaces:**

- Consumes: `resolveRepositoryScope` (Task 2); `SharedEmbeddingCacheConfig` (Task 1).
- Produces:
  - From `claims.ts`: `export function verifyTrustedAncestors(path: string, uid: number): void`, `export async function ensurePrivateDirectory(...)` (already exported), `export function assertLocalFilesystem(path: string): void` (extracted from the coordination-root statfs check; throws on network/userspace FS).
  - `type SharedInactiveReason = 'scope_unavailable' | 'path_overlap' | 'insecure_path' | 'network_filesystem' | 'platform_unsupported'`
  - `type SharedCacheLocation = { status: 'ready'; directory: string; databasePath: string } | { status: 'inactive'; reason: SharedInactiveReason }`
  - `defaultSharedRoot(env: NodeJS.ProcessEnv, homeDirectory: string): string`
  - `resolveSharedCacheLocation(input: { config: SharedEmbeddingCacheConfig; projectRoot: string; storage: StorageConfig; coordinationRoot: string; env: NodeJS.ProcessEnv }): Promise<SharedCacheLocation>`

- [ ] **Step 1: Write failing tests:**
  - `uses XDG_CACHE_HOME when set, else ~/.cache` for `defaultSharedRoot`.
  - `creates <root>/<repositoryId> with 0700` and returns `databasePath` ending in `cache.db`.
  - `rejects overlap` when the directory is inside/contains projectRoot, `storage.rootDir`, `metadataDbPath`, `vectorDbPath`, or the coordination root → `path_overlap`.
  - `ignores memory vector storage in overlap checks` (`vectorDbPath: 'memory://'`) → `ready`.
  - `rejects a symlinked component` and `a directory owned with group/other permissions` → `insecure_path`.
  - `maps a network filesystem to network_filesystem` (inject the statfs probe as in `tests/unit/server/storage-ownership-remote-fs.test.ts`).
- [ ] **Step 2: Run** the new test file — FAIL.
- [ ] **Step 3: Implement** the `claims.ts` extraction (pure move + export) and `location.ts`. `resolveSharedCacheLocation` never throws; every failure maps to an inactive reason.
- [ ] **Step 4: Run** `npx vitest run tests/unit/storage/shared-embedding tests/unit/server` — PASS.
- [ ] **Step 5: Commit** `feat(storage): 共有Cache配置の権限・重複検証を追加`

### Task 4: Codec and store

**Files:**

- Create: `src/storage/shared-embedding/codec.ts`, `src/storage/shared-embedding/store.ts`
- Test: `tests/unit/storage/shared-embedding/codec.test.ts`, `tests/unit/storage/shared-embedding/store.test.ts`

**Interfaces:**

- Consumes: `EmbeddingCacheEntry` (`src/storage/interfaces/metadata-store.ts`).
- Produces:
  - `SHARED_ENCODING = 'f32le'`; `encodeVector(vector: readonly number[]): Buffer`; `decodeVector(blob: Buffer, dimensions: number): number[] | undefined` (undefined on length mismatch or non-finite); `vectorDigest(cacheKey: string, dimensions: number, blob: Buffer): Buffer`.
  - `class SharedStoreError extends Error { readonly code: 'corrupt' | 'schema_mismatch' | 'cantopen' | 'io' }`
  - `class SharedEmbeddingStore` with `static open(databasePath: string, options?: { busyTimeoutMs?: number; now?: () => number }): SharedEmbeddingStore`,
    `lookup(keys: readonly string[], dimensions: number): { vectors: Map<string, number[]>; rejected: number; bytesRead: number }`,
    `publish(entries: readonly EmbeddingCacheEntry[]): { inserted: number; conflicts: number; skippedBusy: number; bytesWritten: number }`,
    `touch(keys: readonly string[]): void`, `usedBytes(): number`,
    `collectGarbage(limits: { maxBytes: number; maxUnusedDays: number }): { deleted: number }`, `close(): void`.

- [ ] **Step 1: Write failing codec tests:** `round-trips float32 values exactly`; `matches Math.fround of a float64 vector` (`decodeVector(encodeVector(v), n)` equals `v.map(Math.fround)`); `rejects wrong length and non-finite`; `digest changes with key, dims or bytes`.
- [ ] **Step 2: Write failing store tests** (temp dir): `creates schema with user_version 1, WAL, auto_vacuum INCREMENTAL, file mode 0600`; `insert-only: second publish of a key with a different vector reports a conflict and keeps the first`; `lookup returns decoded vectors and skips keys absent`; `rejects rows with tampered digest, wrong dimensions or encoding` (tamper via a raw better-sqlite3 handle) and counts them; `chunks lookup at 500 and publish at 256`; `touch updates last_used_day only when older`; `GC deletes oldest by (last_used_day, created_at) down to 90% of maxBytes and rows older than maxUnusedDays`; `open throws schema_mismatch for unknown user_version` and `corrupt for a non-SQLite file`.
- [ ] **Step 3: Run** `npx vitest run tests/unit/storage/shared-embedding` — FAIL.
- [ ] **Step 4: Implement** per design §5.3, §6, §7.1. `publish` uses `BEGIN IMMEDIATE` and returns `skippedBusy` instead of throwing on `SQLITE_BUSY`; SQLite error codes map to `SharedStoreError` codes (`SQLITE_CORRUPT`/`SQLITE_NOTADB` → `corrupt`, `SQLITE_CANTOPEN` → `cantopen`, other I/O → `io`); `lookup` treats `SQLITE_BUSY` after the busy timeout as an all-miss batch.
- [ ] **Step 5: Run** — PASS. **Commit** `feat(storage): 共有Embedding StoreとFloat32 Codecを追加`

### Task 5: Tier state machine and metrics hooks

**Files:**

- Create: `src/storage/shared-embedding/tier.ts`
- Modify: `src/observability/types.ts` (hook type), `src/observability/metrics-collector.ts` (counters/gauge)
- Test: `tests/unit/storage/shared-embedding/tier.test.ts`, `tests/unit/observability/*` for new metrics

**Interfaces:**

- Consumes: Tasks 3–4.
- Produces:
  - `type SharedTierState = { kind: 'disabled' } | { kind: 'inactive'; reason: SharedInactiveReason } | { kind: 'active' } | { kind: 'degraded'; reason: SharedStoreError['code'] | 'reject_threshold' }`
  - `interface SharedEmbeddingTier { lookup(keys: readonly string[], dimensions: number): Map<string, number[]>; publish(entries: readonly EmbeddingCacheEntry[]): void; state(): SharedTierState; close(): void }`
  - `createSharedEmbeddingTier(input: { location: SharedCacheLocation | 'disabled'; limits: { maxBytes: number; maxUnusedDays: number }; hooks?: SharedEmbeddingHooks; log?: (message: string) => void; now?: () => number }): SharedEmbeddingTier`
  - `interface SharedEmbeddingHooks { onSharedEmbeddingCache?(event: { kind: 'rejected' | 'published' | 'publish_skipped' | 'publish_conflict' | 'gc_deleted' | 'bytes_read' | 'bytes_published'; count: number }): void; onSharedEmbeddingState?(state: SharedTierState['kind']): void }` (added to `MetricsHooks`)

- [ ] **Step 1: Write failing tier tests:** `disabled and inactive tiers return empty lookups and ignore publish`; `active tier serves published vectors and touches hits`; `first SharedStoreError degrades permanently and later calls do no I/O` (spy on store); `survives removal of the store directory` (delete dir mid-run; lookup/publish never throw); `degrades after more than 16 rejected rows in one runtime`; `runs GC at most once per 60 s` (fake `now`); `logs one line per state transition without paths`.
- [ ] **Step 2: Write failing metrics test:** collector exposes `nexus_shared_embedding_cache_{rejected,published,publish_skipped,publish_conflict,gc_deleted}_total`, `nexus_shared_embedding_cache_bytes_total{direction="read|published"}`, gauge `nexus_shared_embedding_cache_state{state}`; no other labels.
- [ ] **Step 3: Run** — FAIL. **Step 4: Implement** per design §7.4 and §8. **Step 5: Run** — PASS.
- [ ] **Step 6: Commit** `feat(storage): 共有Cache Tierの縮退制御とMetricsを追加`

### Task 6: Pipeline integration and cache outcome

**Files:**

- Modify: `src/indexer/pipeline.ts` (options ~line 78; embed stage lines 934-1095)
- Modify: `src/observability/types.ts` (`EmbeddingCacheOutcome`), `src/observability/embedding-observer.ts`, `src/observability/runtime-observer.ts` consumers as needed
- Modify: `tests/benchmarks/performance/cache-accounting.ts` (additive `shared_hit`, default 0)
- Test: `tests/unit/indexer/pipeline-shared-cache.test.ts`; existing `tests/unit/indexer/pipeline*.test.ts`, `tests/unit/benchmarks/performance/*` stay green

**Interfaces:**

- Consumes: `SharedEmbeddingTier` (Task 5).
- Produces: `IndexPipelineOptions.sharedEmbeddingCache?: SharedEmbeddingTier`; `EmbeddingCacheOutcome = 'l1_hit' | 'l2_hit' | 'shared_hit' | 'miss'`.

- [ ] **Step 1: Write failing tests** with an in-memory fake tier and the existing test metadata store/provider doubles:
  - `serves shared hits without calling the provider` → provider `embed` not called for those keys; outcome `shared_hit`; vectors written to L1 and `metadataStore.setEmbeddings`.
  - `publishes fresh vectors after the local L2 write` (assert call order).
  - `bypasses the shared tier during integrity recovery` (`integrityRecovery` option set) → no `lookup`, no `publish`, no write-through.
  - `bypasses the shared tier when cache identity is unavailable` (dimension mismatch).
  - `degraded tier yields identical vectors and provider calls to no tier`.
  - `asserts the writer lease before writing shared hits to local L2`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/indexer/pipeline-shared-cache.test.ts` — FAIL.
- [ ] **Step 3: Implement** the lookup between the L2 block and dedup (design §10); merge shared hits into the existing `l2Entries`/`setEmbeddings` call; publish after it; add `shared_hit` to observer, metrics label values and benchmark accounting (schema `outcomes` gains optional-with-default `shared_hit`).
- [ ] **Step 4: Run** `npx vitest run tests/unit/indexer tests/unit/observability tests/unit/benchmarks/performance` and `npm run lint:perf` — PASS.
- [ ] **Step 5: Commit** `feat(indexer): 共有Embedding Tierをpipelineへ統合`

### Task 7: Runtime wiring and status

**Files:**

- Modify: `src/server/runtime-assembly.ts` (pipeline construction ~line 146; close path)
- Modify: index status tool output (locate the `index_status` handler under `src/server/tools/`) and `docs/mcp-tools.md`
- Test: `tests/unit/server/runtime-shared-embedding.test.ts`

**Interfaces:**

- Consumes: Tasks 1, 3, 5, 6.
- Produces: `index_status` field `sharedEmbeddingCache: { state: SharedTierState['kind']; reason?: string }` (D-4: no paths).

- [ ] **Step 1: Write failing tests:** `does not construct a tier when disabled` (no directory created under a temp `XDG_CACHE_HOME`); `constructs an active tier for a Git project when enabled`; `reports inactive scope_unavailable for a non-Git project`; `closes the tier on runtime close`; `index_status exposes state and reason only`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** wiring using `defaultCoordinationRoot()` for overlap checks and `metricsCollector` as hooks. **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(server): 共有Embedding Cacheをruntimeへ接続`

### Task 8: Integration and fault tests

**Files:**

- Create: `tests/integration/shared-embedding-cache.test.ts`
- Create: `tests/integration/fixtures/shared-embedding-publisher.ts` (child-process entry)

**Interfaces:**

- Consumes: `createDisposableWorktreeSet` (`tests/benchmarks/performance/git-fixture.ts`), `createBenchmarkRuntimeFactory`-style runtime construction with the synthetic provider, `analyzeFidelity` (`tests/benchmarks/performance/investigation-300/fidelity.ts`).

- [ ] **Step 1: Write tests** (temp `XDG_CACHE_HOME`, synthetic provider, `test` coordination root setup):
  - `sibling worktree reuses vectors from the first worktree` → second runtime's provider key set equals keys absent from the first; `shared_hit` count equals the shared keys; local L2 of the second worktree contains every used key.
  - `changed sibling embeds only unshared content` (modify 10% of files via `generateFixtureVariant`-equivalent writes) → fidelity `valid`.
  - `warm restart of the second worktree passes integrity preflight` with the shared directory deleted before restart.
  - `worktree state stays isolated` → reuse assertions from `tests/integration/worktree-isolation.test.ts` for catalog/vector/DLQ.
  - `concurrent publishers` → two child processes publish 2,000 overlapping keys; no error, `COUNT(*)` = unique keys, all digests valid.
  - `SIGKILL during publish leaves a usable store` → next open succeeds, no row fails validation.
  - `corrupt cache.db degrades without changing results` → indexing completes, state `degraded`, results equal a disabled run.
- [ ] **Step 2: Run** `npx vitest run tests/integration/shared-embedding-cache.test.ts` — PASS (these tests exercise Tasks 1–7; fix the owning task on failure).
- [ ] **Step 3: Run the full gate:** `npx tsc --noEmit`, `npm run lint`, `npx vitest run`, `npm run build` — PASS.
- [ ] **Step 4: Commit** `test: 共有Embedding Cacheの兄弟Worktree・並行・障害検証を追加`

---

## Out of this plan (requires separate Owner approval)

- #320 correctness scenarios with the shared path and default enablement (design §11.3).
- Re-running the investigation comparison with the real tier; any real-provider (M5) measurement.
- Orphan-scope cleanup tooling (D-5) and automatic quarantine (D-3).
