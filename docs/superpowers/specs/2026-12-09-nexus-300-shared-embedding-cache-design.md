# Nexus #300 — Shared Immutable Embedding Cache Design

**Issue:** [#300 — Reuse immutable embedding artifacts across Git worktrees](https://github.com/yohi/nexus/issues/300)
**Date:** 2026-12-09 (JST)
**Baseline:** `master` at `2b48e3e` (v2.11.1).
**Investigation:** [investigation design](2026-12-09-nexus-300-shared-embedding-cache-investigation-design.md) and
[evidence](../../observability/investigations/300-shared-embedding-cache/README.md); Owner disposition COMPLETE,
ACCEPTED_WITH_LIMITATIONS, implementation value ADOPT.
**Scope / authority:** Implementation design APPROVED for drafting. Product implementation NOT APPROVED. The
plan is [2026-12-09-nexus-300-shared-embedding-cache.md](../plans/2026-12-09-nexus-300-shared-embedding-cache.md).
Stop at the Human Owner Checkpoint (§13).

## 1. Intent

Let sibling Git worktrees of one repository reuse embedding vectors that another sibling already computed with
an identical compatibility fingerprint, so a slow local provider (default `ollama`) is not asked to embed the
same content again. The investigation showed provider-input reductions of 90.04% (10% of files changed) and
70.12% (30% changed). Real-provider time savings, shared-store safety and shared-store access performance are
**not** established and are treated as open in this design.

## 2. Goals, non-goals, anti-goals

Goals:

1. Opt-in shared tier that serves immutable vectors to sibling worktrees of the same Git repository.
2. No change to the cache identity contract (`createEmbeddingCacheIdentity`, `embedding:v1:<fp>:<sha256>`),
   including `apiKey` and headers in the fingerprint.
3. Every worktree keeps its own SQLite metadata (including local L2), catalog, vector activation, file
   mapping, LSP, DLQ and runtime state. Behaviour with the feature disabled is byte-for-byte today's behaviour.
4. No external service, no daemon. SQLite (better-sqlite3, already a dependency) for the shared store.
5. Any shared-store failure degrades to today's L1 → L2 → provider path; indexing never fails because of it.
6. Bounded, path-free observability for hits, misses, rejects, publications and bytes.

Non-goals:

- Sharing across repositories, users or machines; network filesystems.
- Sharing mutable state of any kind (catalog, generations, Merkle, vector index, DLQ, progress, LSP).
- Parser/declaration caching.
- Changing local L2 format, location or lifecycle, or the integrity-preflight algorithm.
- Default enablement (requires §11.3 correctness evidence and a separate Owner decision).
- A CLI for shared-cache administration (manual deletion is documented instead; see §8.4).

Anti-goals (would make the feature a failure even if it "works"):

- A shared-cache hit that changes what the vector store contains compared with a fresh embedding at the point
  of use (§6).
- Integrity preflight returning `INTEGRITY_UNKNOWN` more often because expected vectors are no longer local.
- A sibling's state (paths, generations, DLQ, progress) becoming observable from another sibling.
- Startup or indexing blocked by shared-store contention, corruption or permissions.

## 3. Current behaviour that constrains the design

| Fact | Where | Consequence |
| --- | --- | --- |
| L1: in-process LRU, 10,000 keys | `src/indexer/pipeline.ts:179-296` | Unchanged; shared hits populate L1 |
| L2: `embedding_cache(hash, vector JSON, dimensions, created_at)` per worktree | `src/storage/metadata-store.ts:262, 1378-1462` | Remains the per-worktree authority |
| Embed stage: L1 → L2 → in-window dedup (#383) → provider → write L1 and L2 | `pipeline.ts:934-1095` | Shared lookup slots between L2 miss and provider |
| L2 writes suppressed during integrity recovery | `pipeline.ts:376-382, 1075` | Shared publication and write-through obey the same flag |
| L2 writes guarded by the writer lease | `pipeline.ts:1076` (`assertWriterLease`) | Write-through to local L2 keeps the guard |
| Integrity preflight reads **expected** vectors from L1 then local L2 and compares with LanceDB rows using `Math.fround` | `integrity-preflight.ts:82-90`, `integrity-preflight-rows.ts:11, 66` | Local L2 must hold every vector used; float32 is the effective precision |
| LanceDB rows are float32 | `src/storage/vector-store.ts:49` | Float32 shared encoding is exact at the point of use |
| `deleteEmbeddings`/`clearEmbeddings`/`pruneEmbeddings` have no production callers | `metadata-store.ts` only | No existing deletion path needs to reach the shared tier |
| Coordination root `~/.local/state/nexus-ownership-v1`, 0700, uid/symlink/network-FS checks | `src/server/storage-ownership/claims.ts:29-245` | Reuse the private-directory and network-FS checks |
| No Git discovery in `src/` | — | A small filesystem-only resolver is needed (§5.1) |

## 4. Approaches considered (L1/L2 responsibility)

| Approach | Description | Trade-off | Decision |
| --- | --- | --- | --- |
| A. Replace local L2 | Worktrees read/write only the shared store | Preflight loses its expected-vector source whenever shared GC evicts a key → more `INTEGRITY_UNKNOWN`; a shared-store failure removes all persistent caching; largest blast radius | Rejected |
| B. Shared store as authoritative L2 with per-worktree pins | Reference counts per worktree prevent eviction | Cross-worktree mutable bookkeeping (exactly what #300 forbids sharing), crash-safe refcounts across processes | Rejected |
| **C. Shared read-through tier (L3) with write-through into local L2** | L1 → local L2 → shared → provider; shared hits are copied into L1 and local L2; fresh vectors are published to shared after the local write | Duplicates bytes (local JSON + shared float32); shared is a pure accelerator that can be deleted at any time without correctness impact | **Chosen** |

With Float32 encoding the coexistence overhead is small: for the large synthetic profile at 10% change with two
siblings, independent local L2 ≈ 7.62 GB (JSON, 1024-dim estimate) and the shared store ≈ 0.81 GB
(198,502 × 4,096 B), i.e. about +10.7% total, versus +55% if the shared store used JSON.

Responsibilities after the change:

| Tier | Scope | Mutability | Authority | Lifetime |
| --- | --- | --- | --- | --- |
| L1 | Process | LRU | Accelerator | Runtime |
| Local L2 | Worktree storage | Insert/update by owning writer | Expected-vector source for preflight; per-worktree persistent cache | Worktree storage lifetime |
| Shared L3 | Repository (Git common dir) per user | Insert-only vectors; LRU day stamp; GC deletes | Accelerator only; never consulted by preflight | Bounded by size/age GC |

## 5. Sharing scope and storage layout

### 5.1 Repository identity

`resolveRepositoryScope(projectRoot)` (new, filesystem-only, no `git` subprocess):

1. Walk up from the canonical `projectRoot` to the nearest `.git` entry, bounded by the filesystem root.
2. `.git` directory → common dir is that directory (or its `commondir` target if present).
3. `.git` file → parse a single `gitdir: <path>` line (relative to the file's directory), then read
   `<gitdir>/commondir` (relative to `<gitdir>`) when present; otherwise the gitdir itself is the common dir.
4. Canonicalize with `realpath`; reject on parse error, missing target, or symlink loops → scope `unavailable`.
5. `repositoryId = sha256("nexus-shared-embedding-scope-v1\0" + canonicalCommonDir)`.

Non-Git projects resolve to `unavailable` and the feature stays inactive (logged once, metric state). Linked
worktrees, detached HEAD and dirty trees share one scope; separate clones of the same remote do not.

### 5.2 Layout

```text
<root>/                                  default: ${XDG_CACHE_HOME:-$HOME/.cache}/nexus/shared-embeddings-v1
  <repositoryId>/                        0700, owner uid, no symlink components
    cache.db  cache.db-wal  cache.db-shm 0600
```

- `<root>` is configurable (§9). The default lives under the XDG cache directory because the contents are
  regenerable; the ownership coordination root under `~/.local/state` is not reused for data.
- No repository path, file path, or secret is written to disk; the directory name is a digest.
- At activation the resolved directory must not be inside, or contain, the project root, any configured storage
  target (`storage.rootDir`, `metadataDbPath`, `vectorDbPath`) or the coordination root. Violations disable the
  feature for that runtime (never fail startup).

### 5.3 Schema (`user_version = 1`)

```sql
PRAGMA auto_vacuum = INCREMENTAL;   -- set before the first table is created
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
-- meta: schema='nexus-shared-embedding-v1', encoding='f32le'
CREATE TABLE IF NOT EXISTS vectors (
  cache_key     TEXT    PRIMARY KEY,   -- existing identity key, unchanged
  dimensions    INTEGER NOT NULL CHECK (dimensions > 0),
  encoding      TEXT    NOT NULL CHECK (encoding = 'f32le'),
  vector        BLOB    NOT NULL,      -- dimensions * 4 bytes, little-endian float32
  digest        BLOB    NOT NULL,      -- sha256(cache_key ‖ 0x00 ‖ encoding ‖ dims(u32le) ‖ vector)
  created_at    INTEGER NOT NULL,      -- epoch seconds
  last_used_day INTEGER NOT NULL       -- epoch day; coarse LRU stamp
) STRICT;
CREATE INDEX IF NOT EXISTS vectors_lru ON vectors (last_used_day, created_at);
```

An unknown `user_version` or `meta.schema`/`meta.encoding` makes the store `degraded` (read-only use is not
attempted). Migrations are out of scope; a future version uses a new `shared-embeddings-v2` root.

## 6. Vector encoding

| Encoding | Bytes per 1024-dim vector | Precision vs provider output | Precision at point of use | Compatibility |
| --- | ---: | --- | --- | --- |
| JSON text (as local L2) | ≈ 21,108 (linear estimate from 2,638.5 B at 128 dims) | Exact double | Exact | Same as L2; slow parse; 5.2× larger |
| Float64 BLOB | 8,192 | Exact double | Exact | New codec |
| **Float32 BLOB** | **4,096** | Rounded to float32 | **Exact**: LanceDB stores float32 and preflight compares `Math.fround` values | New codec |

Decision: **Float32 little-endian**. A shared hit decodes to the float32-representable doubles; the same values
go to L1, local L2 (as JSON) and LanceDB, so a worktree's own preflight stays self-consistent, and LanceDB
receives the same float32 values it would have stored from a fresh float64 vector. The `encoding` column allows
a future codec without changing cache keys; a codec mismatch is treated as a miss.

## 7. Immutable publication and inter-process safety

### 7.1 Operations

| Operation | Statement | Transaction / limits | On `SQLITE_BUSY` |
| --- | --- | --- | --- |
| Lookup | `SELECT cache_key, dimensions, encoding, vector, digest FROM vectors WHERE cache_key IN (…)` | Autocommit read; ≤ 500 keys per statement | Retry once within `busy_timeout`; then treat batch as miss |
| Publish | `INSERT INTO vectors … ON CONFLICT(cache_key) DO NOTHING` | `BEGIN IMMEDIATE`; ≤ 256 rows per transaction | Skip the batch (best effort), count `publish_skipped_busy` |
| Touch | `UPDATE vectors SET last_used_day = ? WHERE cache_key IN (…) AND last_used_day < ?` | Same as publish; at most once per key per day per runtime | Skip |
| GC | `DELETE … ORDER BY last_used_day, created_at LIMIT n` + `PRAGMA incremental_vacuum` | `BEGIN IMMEDIATE`; ≤ 2,000 rows per transaction | Skip this round |

`busy_timeout` is short (default 250 ms) because better-sqlite3 is synchronous on the event loop.

### 7.2 Invariants

1. **Insert-only vectors.** A row's `vector`, `dimensions`, `encoding` and `digest` never change after commit.
   First writer wins; a later divergent vector for the same key (non-deterministic provider) is dropped and
   counted as `publish_conflict` without reading the existing row in the hot path.
2. **Validated reads.** A row is used only if `encoding = 'f32le'`, `dimensions` equals the provider dimensions,
   `length(vector) = dimensions × 4`, the digest matches and every component is finite. Otherwise it is a miss
   counted as `rejected`; the read path never deletes.
3. **Atomic publication.** Rows become visible only at commit; a crash before commit leaves no partial row
   (SQLite WAL atomic commit). Crash during GC leaves either the pre- or post-transaction state.
4. **Local-first ordering.** Fresh vectors are written to local L2 first, then published. Shared hits are written
   to L1 and local L2 before being used. Publication failure never affects the local result.
5. **Recovery neutrality.** When `suppressPersistentEmbeddingWrites` is active (integrity recovery), the pipeline
   neither publishes nor writes shared hits through to local L2; shared lookups are also skipped so recovery
   behaves exactly as today.
6. **Lease neutrality.** Local writes keep `assertWriterLease`; the shared store is multi-writer by design and is
   not a #297 ownership target.

### 7.3 Access control

- Create `<root>` and `<repositoryId>/` with 0700 and files with 0600; verify owner uid and reject symlinked
  components using the existing private-directory checks (`ensurePrivateDirectory`, trusted ancestors) from
  `claims.ts`, extracted into a shared helper without behaviour change.
- Reject network/userspace filesystems with the same statfs magic list used for the coordination root.
- Open with `fileMustExist` after creation; never follow a symlinked `cache.db`.

### 7.4 Failure handling and fallback

State machine per runtime: `disabled` (config off) → `inactive(reason)` (scope unavailable, path conflict,
insecure path, network FS) or `active` → `degraded(reason)` on the first unexpected error (`SQLITE_CORRUPT`,
`SQLITE_NOTADB`, `SQLITE_IOERR`, `SQLITE_CANTOPEN`, schema mismatch, repeated digest rejects above a bound).
`degraded` is sticky for the runtime lifetime (circuit breaker): no further shared I/O; L1 → L2 → provider
continues unchanged. One bounded log line per transition; no automatic file deletion or quarantine.

## 8. Capacity management and GC

### 8.1 Limits

- `maxBytes` per repository store, default 2 GiB (≈ 520,000 vectors at 1024 dims; the large synthetic profile
  needs ≈ 0.74 GB for 180,502 keys). Minimum 64 MiB.
- `maxUnusedDays`, default 90: rows not touched for longer are eligible regardless of size.

### 8.2 Trigger and algorithm

After a successful publish, at most once per 60 s per runtime: if `(page_count − freelist_count) × page_size`
exceeds `maxBytes`, delete oldest rows by `(last_used_day, created_at)` in bounded transactions until usage is
≤ 90% of `maxBytes`, also deleting rows older than `maxUnusedDays`; then run `PRAGMA incremental_vacuum` for the
freed pages. GC never blocks indexing longer than one bounded transaction.

### 8.3 Why eviction is safe

Every vector a worktree used is already in its local L2 (§7.2-4); eviction only removes acceleration for
worktrees that have not yet embedded that content. A concurrent reader either sees the full row or no row.

### 8.4 Deletion and orphaned scopes

- Deleting `<root>/<repositoryId>/` while no Nexus runtime of that repository runs is always safe.
- Deleting it while runtimes run is tolerated: open handles keep working or degrade (§7.4).
- Scopes of deleted repositories are not discovered automatically in this version (§13 decision).

## 9. Configuration

`.nexus.json`:

```jsonc
{
  "embeddingCache": {
    "shared": {
      "enabled": false,           // opt-in
      "directory": null,          // null → ${XDG_CACHE_HOME:-$HOME/.cache}/nexus/shared-embeddings-v1
      "maxBytes": 2147483648,     // ≥ 67108864
      "maxUnusedDays": 90         // ≥ 1
    }
  }
}
```

Environment overrides (same precedence pattern as existing `NEXUS_*` variables; env wins over file):

| Variable | Type |
| --- | --- |
| `NEXUS_SHARED_EMBEDDING_CACHE` | `true` / `false` |
| `NEXUS_SHARED_EMBEDDING_CACHE_DIR` | absolute path |
| `NEXUS_SHARED_EMBEDDING_CACHE_MAX_BYTES` | positive integer ≥ 67108864 |

Validation errors in these keys are configuration errors (consistent with existing validators). Runtime
conditions (non-Git, insecure path, network FS) are not errors; they produce `inactive(reason)`.

Provider policy: provider-independent. The feature is meaningful for slow providers (documentation recommends it
for local `ollama`); it works for `openai-compat`/`bedrock` as well, where the fingerprint already separates
credentials and endpoints. `test` is allowed so the feature is testable.

Opt-in policy: default `false`. Default enablement requires §11.3 and a separate Owner approval.

## 10. Pipeline and observability changes

- `IndexPipelineOptions.sharedEmbeddingCache?: SharedEmbeddingTier` (interface: `lookup(keys, dimensions)`,
  `publish(entries)`, `state()`), constructed in `runtime-assembly.ts` only when enabled and the cache identity
  exists (dimensions match).
- Embed stage: after the L2 lookup, query shared for remaining keyed misses; hits become outcome `shared_hit`,
  populate L1 and join the local `setEmbeddings` batch (under `assertWriterLease`, skipped under recovery
  suppression). Remaining misses follow the existing dedup → provider path; fresh entries are published after
  the local write.
- Integrity preflight, recovery journal, full rebuild and incremental paths are unchanged; they keep reading L1
  and local L2.
- `EmbeddingCacheOutcome` gains `'shared_hit'`; Prometheus lookup label gains the value; new bounded counters:
  `nexus_shared_embedding_cache_{rejected,published,publish_skipped,publish_conflict,gc_deleted}_total`, byte
  counters for read/published payload, and a state gauge (`disabled|inactive|active|degraded`). No path, repo
  or key labels.
- Benchmark `cacheAccounting` schema gains `shared_hit` additively (formal baselines remain valid: absent = 0).
- `index_status` exposure of the shared state is an Owner decision (§13); the default plan exposes only the
  state enum and reason code.

## 11. Testing and correctness verification

### 11.1 Unit (minimum)

- Scope resolver: `.git` directory, linked worktree `.git` file, relative `gitdir`/`commondir`, nested project
  inside a repository, non-Git, malformed files, symlink loop.
- Codec: float32 round trip; `Math.fround` equivalence with a fresh float64 vector; digest mismatch, wrong
  length, wrong dimensions, non-finite → rejected.
- Store: schema creation, insert-only conflict, touch, GC ordering and bound, unknown schema → degraded.
- Path safety: overlap with project/storage/coordination root, 0700/0600, symlinked components, network FS stub.
- Config: defaults, env precedence, validation bounds.
- Pipeline: shared hit avoids provider and writes L1/L2; publication after fresh embed; recovery suppression
  (no lookup, no publish, no write-through); degraded tier falls back with identical results; identity absent →
  bypass; observer emits `shared_hit`.

### 11.2 Integration (minimum)

- Two real sibling worktrees (existing Git fixture), sequential runtimes: second runtime's provider-input set
  equals the expected unshared set (reuse `investigation-300/fidelity.ts`), local L2 holds all used vectors, a
  warm restart passes integrity preflight, and #297 isolation checks for catalog/vector/DLQ remain green.
- Two concurrent child processes publishing overlapping keys: no errors, unique rows, valid digests.
- `SIGKILL` during publish: store opens; no partial rows; next runtime active.
- Corrupt `cache.db`: runtime reaches `degraded`, indexing completes with today's results.

### 11.3 Before default enablement (not part of the opt-in delivery)

- #320 correctness scenarios executed with the shared path enabled on sibling worktrees: stale/wrong-source and
  cross-worktree leakage rates must not increase versus disabled.
- Re-run of the investigation comparison with the real shared tier instead of seeding (separately approved).

## 12. Traceability to the investigation

| Investigation result | Design consequence |
| --- | --- |
| R = 90.04% at 10%, 70.12% at 30% (small; O equal at all profiles) | Value basis for ADOPT; repository-scoped sharing |
| Seed fidelity valid: no seeded key resubmitted, no dropped/orphan inputs | Read-through placement after L2 and before dedup/provider is sufficient |
| Same-commit R = 100% after #383; in-window dedup already removes intra-run repeats | Shared tier targets cross-worktree repeats only |
| Synthetic time within noise; time savings are projections | No performance claim; bounded metrics to observe real hits |
| JSON 2,638.5 B/entry @128 dims; coexistence nearly doubles JSON bytes | Float32 codec (§6); coexistence overhead ≈ +10.7% |
| Preflight depends on local L1/L2 (found during design) | Write-through to local L2; shared never authoritative |
| Fingerprint includes `apiKey`/headers (investigation §7) | Kept unchanged; differing credentials simply do not share |
| Cumulative reduction grows with sibling count (72.0% at N = 5, 10% change) | Single per-repository store rather than pairwise transfer |

## 13. Residual risks and Owner decisions

Residual risks:

1. Real-provider time savings and shared-store access latency are unmeasured.
2. Synchronous SQLite I/O on the event loop; mitigated by bounded batches and short `busy_timeout`.
3. Non-deterministic providers: first-writer-wins means siblings may index slightly different (but valid)
   vectors for identical content than they would have computed themselves.
4. Orphaned scopes of deleted repositories consume disk until manually removed.
5. Correctness/leakage for default enablement depends on #320 coverage not yet executed.

Owner decisions required before implementation:

| # | Decision | Proposed default |
| --- | --- | --- |
| D-1 | Default root location | `${XDG_CACHE_HOME:-$HOME/.cache}/nexus/shared-embeddings-v1` |
| D-2 | `maxBytes` / `maxUnusedDays` defaults | 2 GiB / 90 days |
| D-3 | Corruption handling | Degrade only; no automatic quarantine/deletion |
| D-4 | `index_status` exposure | State enum + reason code only |
| D-5 | Orphan scope cleanup | Documented manual deletion now; tooling later |
| D-6 | Delivery scope | Opt-in for all providers (docs recommend Ollama) |

## 14. Owner notes for implementation (APPROVE_WITH_NOTES, 2026-12-09)

Design and plan approved with notes; D-1 … D-6 approved (D-2 amended below); Tasks 1–8 approved for direct
execution; initial enablement opt-in; default enablement and M5 not approved. These notes take precedence over
§5–§11 where they differ.

### F-001 — Storage safety boundary (Tasks 2–4)

- A `.git`/`commondir` reference alone does not establish a scope. The resolved common dir must be a real
  directory owned by the process uid containing `HEAD` and `objects/`. For a linked worktree, the back-reference
  `<gitdir>/gitdir` must point to the worktree's own `.git` file (Git's two-way link). Anything unverifiable →
  `inactive(scope_unavailable)`.
- `cache.db`, `cache.db-wal`, `cache.db-shm`, when present, must be regular files (not symlinks), owned by the
  process uid, without group/other permission bits, and with link count 1 (no hardlinks).
- Path overlap is decided on canonical real paths (existing ancestor resolved with `realpath`) **before** any
  directory or file is created.
- An existing database is first opened read-only and its `user_version` and `meta` schema/encoding are verified
  before any write, pragma change or WAL switch. A new database is created with exclusive create (`0600`).
- The opened database's device/inode is re-checked before publication and GC; deletion or replacement of the
  database or its directory while running → `degraded(replaced)`.
- Complete defence against arbitrary tampering by the same uid is not a requirement.
- Every unsafe or unverifiable condition disables only the shared tier; Nexus continues normally.

### F-002 — Capacity and GC (Tasks 4–5)

- Defaults 2 GiB / 90 days. `maxBytes` is a **soft limit on SQLite logical usage**
  `(page_count − freelist_count) × page_size`; it is not a hard bound on file size or WAL.
- While logical usage exceeds `maxBytes`, new publication is skipped (`publish_skipped`, reason capacity) and GC
  runs incrementally.
- Per GC round: at most one delete transaction of ≤ 2,000 rows and `PRAGMA incremental_vacuum(1024)`; rounds at
  most once per 60 s per runtime.
- Rows unused for more than `maxUnusedDays` are deleted even when under the limit.
- GC/capacity failures are counted and never fail indexing; storage errors degrade the tier as in §7.4.

### F-003 — Pipeline integration (Tasks 6–7)

- Shared hits are written to local L2 even when no provider call happens.
- Chunk ↔ vector correspondence is preserved for mixed shared hits and misses.
- Provider failures keep the existing failure handling and DLQ contract; nothing is published for failed work.
- Publication happens only after the local L2 write succeeded; local L2 write errors propagate exactly as today
  and are never swallowed as shared-tier failures.
- Writer-lease verification is kept; integrity recovery stops shared lookup, publication and write-through.
- Each chunk occurrence has exactly one terminal outcome (`l1_hit`, `l2_hit`, `shared_hit` or `miss`), consistent
  across observer, diagnostic counters, metrics and benchmark accounting.
- Decoded float32 vectors are re-checked for dimensions and finiteness before use.

### F-004 — Publication and concurrency tests (Tasks 4, 8)

- `SQLITE_BUSY` publication skips are a normal degradation; concurrency tests do not require every key to be
  stored, only that stored rows are uncorrupted, unique and never overwritten.
- `ON CONFLICT DO NOTHING` outcomes are reported as conflicts with existing keys (`publish_conflict`), not as
  content divergence; divergence is never claimed without comparing vectors.
