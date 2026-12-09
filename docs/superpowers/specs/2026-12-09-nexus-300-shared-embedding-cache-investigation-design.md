# Nexus #300 — Sibling-Worktree Shared Embedding Cache Investigation Design

**Issue:** [#300 — Reuse immutable embedding artifacts across Git worktrees](https://github.com/yohi/nexus/issues/300)
**Date:** 2026-12-09 (JST)
**Baseline:** `master` at `2b48e3e` (v2.11.1 release merge; includes #383 within-window deduplication and #386 cache accounting validation).
**Decision:** Human Owner selected option A in brainstorming: investigation design and measurement plan only.
**Scope / authority:** DESIGN_ONLY. This document defines what to measure, how, and how to decide. Measurement execution, benchmark harness changes, shared-cache implementation, product code, cache identity, existing storage and operational settings are **not authorized** by this document. Stop at the Human Owner Checkpoint (§9).

## 1. Intent

Decide, with the least new measurement, whether sharing immutable embedding vectors between sibling Git worktrees is worth implementing. The motivation recorded in #299/#300 is avoiding provider inference that is already known to be slow on local CPU providers (CPU bge-m3 ≈ 3.23 inputs/s in controlled microbenchmarks; batch/concurrency tuning showed no material benefit), not tuning the provider further.

The investigation answers four questions:

1. **Overlap** — what fraction of a sibling's compatible cache keys already exist in another sibling's cache, for identical and partially changed trees?
2. **Avoided provider work** — when that overlap is made available as a pre-seeded cache, how many provider inputs disappear?
3. **Time** — how much indexing / time-to-ready that avoided work represents, both on the synthetic harness and projected onto a real slow provider?
4. **Capacity** — what a shared store of immutable vectors would cost in bytes compared with today's per-worktree caches?

## 2. Goals, non-goals, anti-goals

Goals:

- Evaluate sibling worktrees that use the **same embedding configuration** (identical `createEmbeddingCacheIdentity` fingerprint).
- Compare **same-commit** siblings and **partially changed** siblings.
- Prefer simulation through the existing cache seed path (`seedCompatibleCache`) over building any shared store.
- Report provider-input reduction rate, compatible-key overlap rate, indexing time and cache capacity.
- Define adopt / conditional adopt / hold / reject criteria before any measurement runs.

Non-goals:

- No change to `src/indexer/embedding-cache-identity.ts`, its fingerprint contents, or key format.
- No change to product code, SQLite schema, LanceDB layout, storage ownership (#297), configuration defaults or environment.
- No shared-cache prototype, cross-process publication protocol or GC design (deferred to a separately approved implementation design).
- No mandatory rerun of the full medium/large benchmark suites.
- No parser/declaration cache (explicitly deferred by #300).
- No different-configuration sharing (other model, dimensions, provider options).

Anti-goals (would make the investigation a failure even if it "works"):

- Results that silently mix pre-#383 and post-#383 submitted-input counts.
- Treating synthetic-provider wall-clock deltas as real-provider savings.
- Seeding that hides provider-bound misses (a seeded run must not reach the provider for a seeded key).
- Repeating measurements without a concrete decision need.

## 3. Current state (evidence already available)

### 3.1 Cache structure

- **L1:** in-process LRU `Map` in `IndexPipeline`, default capacity 10,000 keys.
- **L2:** `embedding_cache(hash, vector, dimensions, created_at)` in `<project>/.nexus/metadata.db`; vectors stored as JSON text. Per worktree.
- **Key:** `embedding:v1:<sha256(fingerprint)>:<sha256(contentHash)>`. The fingerprint covers `textVersion`, provider, model, dimensions, `baseUrl`, `region`, `profile`, `apiKey`, normalized headers, `ollamaNumThread`, `requestSemanticsVersion`.
- Keys are content-addressed and contain no path or worktree component, so a vector written by one sibling is already a valid L2 hit for another sibling with the same fingerprint.

### 3.2 Existing harness pieces (reused, not modified by this document)

| Piece | Location | Role in this investigation |
| --- | --- | --- |
| Sibling scenario | `tests/benchmarks/performance/sibling-scenarios.ts`, `git-fixture.ts` | Same-commit "no sharing" baseline: two detached worktrees of one generated commit, independent empty state |
| L2 rebuild scenario | `worker-scenario.ts` (`runL2RebuildJob`) | Same-commit "shared cache" simulation: verified copy of compatible keys into a fresh empty store, then cold runtime start |
| Cache seed | `cache-seed.ts`, `cache-transfer.ts`, `cache-seed-target.ts` | Sorted ≤512-key batches, read-back digest verification, exact final key membership |
| Cache accounting | `cache-accounting.ts` | `l1_hit`/`l2_hit`/`miss`, `providerCalls`, `submittedInputs`, `distinctProviderKeys`, multiset digest |
| Increment | `fixtures.ts` (`applyIncrement`) | One modified, one added, one deleted file |
| Artifact bytes | `contracts.ts` (`artifactBytesSchema`) | Settled `metadataBytes` / `vectorBytes` (apparent bytes) |

### 3.3 Recorded small-profile results (pre-#383, commit `7bd27fe9`, synthetic provider)

Three sibling pairs and three L2 rebuilds, from `docs/observability/benchmarks/small.json`:

| Scenario | Submitted inputs | Provider calls | L2 hits | `indexing_operation_ms` (3 runs) |
| --- | ---: | ---: | ---: | --- |
| `sibling_first` (cold) | 1,888 | 7 | 0 | 10,764 / 10,104 / 10,330 |
| `sibling_second` (cold, independent) | 1,888 | 7 | 0 | 10,871 / 9,313 / 9,638 |
| `l2_rebuild` (seeded, 1,807 keys) | 0 | 0 | 1,888 | 9,613 / 9,114 / 9,702 |

Interpretation:

- Same-commit reuse removes **100%** of provider inputs in this workload (1,888 → 0); 1,888 submitted vs 1,807 unique keys shows within-run repeats that #383 now deduplicates.
- Synthetic wall-clock improves only ≈ 5–10%, because the synthetic provider costs almost nothing; the remaining ≈ 9.5 s is parsing, chunking, storage and catalog work. **Time savings therefore cannot be read from the synthetic harness and must be projected (§5.3).**
- Settled per-worktree `metadataBytes` ≈ 8.6 MB, `vectorBytes` ≈ 2.5 MB; the `embedding_cache` share is not separated.
- The #300 investigation-start conditions (≥80% repeated first-worktree inputs; indexing ≥50% of cold `runtime_ready_ms`) are **treated as satisfied** per Owner direction and are not re-measured.
- Medium and large reports are `incomplete` (scenario-worker deadline exhaustion); no medium/large sibling or L2 data exists.

## 4. Constraints of the existing harness

These limit what the measurements can prove and must be stated in every result:

1. **Fixed 128 dimensions.** `syntheticEmbeddingConfig.dimensions = 128`, `cache-transfer.ts` validates `length(128)`, and `requireCompatibility` rejects non-128 endpoints. Byte and time numbers for real models (e.g. bge-m3, 1024 dims) are extrapolations.
2. **Synthetic provider is near-zero cost.** Provider-input counts are exact; provider time is not representative.
3. **Synthetic fixture content.** Generated TypeScript recipes (`small` = 100 files × 10 declarations); chunk size and duplication differ from real repositories.
4. **Exact-membership seeding.** `seedCompatibleCache` requires every target-manifest key to exist in the source (`source_cache_membership` otherwise) and an empty target. It cannot seed a partially changed target as-is (§5.2).
5. **L2 target is not a Git worktree.** `createCacheSeedTarget` creates a temp project, not a linked worktree. Acceptable here because keys are content-only, but it does not exercise Git/worktree discovery.
6. **Seed copies only expected keys**, not a union of stores; it models "a shared store that contains exactly what the sibling needs", i.e. an upper bound on hit rate for the given overlap.
7. **Single host, uncontrolled OS cache and background load**; recorded per run, not eliminated.
8. **Pre-#383 baseline.** Recorded numbers predate within-window deduplication; current-master submitted inputs must be re-observed before comparing.
9. **Medium/large runs exhaust worker deadlines**; only smoke/small runtime scenarios are reliably executable.

## 5. Measurement design

### 5.1 Approaches considered

| Approach | What it gives | Trade-off | Decision |
| --- | --- | --- | --- |
| A. Seed-based simulation with existing harness (+ minimal test-only extensions) | Exact provider-input reduction, same validation/audit gates, no product change | 128-dim synthetic only; time must be projected | **Chosen** (Owner direction) |
| B. Offline key-set analysis only | Cheap overlap at any profile size, including large | Does not prove the pipeline actually avoids the provider | Used as Phase M1 to supplement A |
| C. Prototype shared store | Real coordination/storage overhead | Requires product-code change; out of authority | Rejected for this phase |
| D. Real-provider end-to-end sibling runs | Real time savings | Slow, noisy, uncontrolled host; #299 already showed limited repeatability | Optional bounded confirmation only (M5) |

### 5.2 Phases

All phases run on current `master` (≥ `2b48e3e`) with `syntheticEmbeddingConfig` unless noted. Reports go to the gitignored `reports/` directory until the Owner decides what to publish.

**M0 — Evidence reuse (no execution).** Done in §3.3. Establishes that same-commit overlap is total and that synthetic time is not provider-bound.

**M1 — Offline compatible-key overlap (test-side code, no runtime).**
For profiles `smoke`, `small`, `medium`, `large`, generate manifest A, derive manifest B at change levels L ∈ {0, `applyIncrement` (3 files), 10%, 30% of files modified}, and compute with `expectedCacheKeys`:

- `K_A`, `K_B` = unique compatible keys;
- overlap rate `O = count(K_A ∩ K_B) / count(K_B)`;
- expected misses `M_exp = count(K_B \ K_A)`;
- union size `count(K_A ∪ K_B)` for capacity (M4).

Requires a test-side generator for 10%/30% change levels using the existing `writeRecipe(..., { variant: 'modified' })`. Large-profile manifests are cheap because no indexing runs.

**M2 — Same-commit seeded simulation on current master.**
Run the existing small profile (`npm run --silent test:perf -- --profile small --output reports/300-small-<n>.json`) twice. Use `sibling_first`/`sibling_second` as no-share baseline and `l2_rebuild` as shared simulation. Smoke runs first as a harness sanity check. Purpose: refresh pre-#383 numbers; confirm `submittedInputs` (cold) ≈ unique keys and `miss = 0` (seeded).

**M3 — Partially changed seeded simulation (test-side harness extension).** Fidelity rules amended by §10 F-001.
Add a benchmark-only job (e.g. `l2_partial_rebuild`) that:

1. builds and settles worktree A (source) as today;
2. generates target B at change level L;
3. seeds `K_A ∩ K_B` only, keeping batch ≤512, read-back verification and exact membership **on the intersection**; records `M_exp`;
4. starts a cold runtime on B and records cache accounting, endpoints, audit and validation.

Fidelity check: `submittedInputs(B) == M_exp` (after #383 dedup) and no provider call for a seeded key. A mismatch is a validity failure to investigate, not a result. Run on `small` at the three non-zero change levels, once each; repeat only if a decision boundary is within noise.

**M4 — Capacity (read-only).** Amended by §10 F-003.
On settled M2/M3 stores before disposal, record `COUNT(*)` and `SUM(length(vector))` from `embedding_cache` via a read-only connection, alongside the existing `artifactBytes`. Derive bytes/key at 128 dims; project to 1024 dims linearly (JSON text grows ~linearly with component count) and label as projection. Compare:

- today: Σ per-worktree `embedding_cache` bytes for N siblings;
- shared: `count(∪ K)` × bytes/key (+ per-worktree remainder if local L2 is retained).

**M5 — Optional bounded real-provider confirmation (separate approval).**
One cold vs seeded pair on a bounded subset (e.g. ≈40 files, as in #299) with the Owner's local Ollama bge-m3 and identical fingerprint, to check that real time saved ≈ avoided inputs ÷ observed throughput. Only run if the decision in §6 depends on the projection.

### 5.3 Metrics and formulas

| Metric | Definition | Source |
| --- | --- | --- |
| Provider input reduction `R` | `1 − submittedInputs(seeded) / submittedInputs(cold)` for the same target manifest | M2, M3 cache accounting |
| Compatible-key overlap `O` | `count(K_source ∩ K_target) / count(K_target)` | M1 |
| Seeding fidelity | `submittedInputs(seeded) − M_exp` (must be 0) | M3 |
| Synthetic indexing delta | `indexing_operation_ms` and `runtime_ready_ms`, cold vs seeded | M2, M3 |
| Projected provider time saved `T_proj` | `avoided inputs ÷ throughput`, using 3.23 inputs/s (CPU bge-m3, #299) as the reference slow provider; report also for a fast remote provider assumption supplied by the Owner | M2/M3 counts |
| Seed overhead | `cache_seed_ms` per key (proxy for shared-store read cost) | M2, M3 |
| Capacity | bytes/key, per-worktree vs shared totals at 128 and projected 1024 dims | M4 |
| Validity | audit valid, retrieval validation valid, `miss = 0` for seeded keys, no invalid records | all runtime phases |

Reference arithmetic from M0 (illustrative, pre-#383): 1,807 avoided unique inputs ÷ 3.23 inputs/s ≈ 560 s per sibling cold index on the small fixture, versus ≈ 9.5 s of non-provider work.

## 6. Decision criteria

> **Superseded by §10 F-002** (Owner APPROVE_WITH_NOTES, 2026-12-09). The table below is retained as the original proposal; its thresholds are now desirable targets, not adoption requirements.

Thresholds are proposals for Owner confirmation at the checkpoint. All require valid runs (audit/validation valid, fidelity 0, no seeded-key provider call).

| Decision | Conditions |
| --- | --- |
| **Adopt** (proceed to a separately approved implementation design) | Same-commit `R ≥ 95%`; at 10% change `R ≥ 80%` and `abs(R − O) ≤ 5 pt`; `T_proj ≥ 300 s` per sibling cold index on the small reference, or ≥ 50% of projected cold indexing time; shared capacity for 2 siblings ≤ today's 2 × per-worktree `embedding_cache` bytes; seed overhead < 5% of `T_proj` |
| **Conditional adopt** (opt-in, default off, scoped) | Adopt thresholds met only for same-commit / ≤10% change, or only for slow local providers (`T_proj` large for CPU Ollama, small for remote APIs); or capacity acceptable only with a bounded lifecycle that still needs design |
| **Hold** | Any required phase invalid or incomplete; fidelity ≠ 0 without explanation; decision hinges on the real-provider projection and M5 was not approved/run; results within noise of a threshold |
| **Reject** | At 10% change `R < 50%`; or `T_proj < 60 s` for the reference slow provider; or shared capacity exceeds today's per-worktree total; or seeding exposes a correctness issue attributable to key semantics (wrong-source vector, cross-worktree leakage) |

Regardless of outcome, default enablement additionally requires #320 correctness scenarios covering the shared path (unchanged from #300).

## 7. Findings to carry into any later implementation design

Recorded here; not acted on now (cache identity is frozen for this investigation):

- The fingerprint includes `apiKey` and all headers. Siblings using different credentials for the same model never share, and a shared store keyed this way would co-locate hashes derived from credentials across worktrees. A future design must decide whether credential material belongs in the compatibility identity.
- Vectors are JSON text in SQLite; a shared immutable store may prefer a binary encoding, which changes capacity numbers from M4.
- Local L2 duplication: if worktree-local `embedding_cache` is retained alongside a shared store, capacity roughly doubles for shared keys.

## 8. Left to the builder (harness implementer, after approval)

- Exact names/shape of the M1 generator and M3 job, as long as they live under `tests/benchmarks/performance/`, reuse `seedCompatibleCache` invariants (batch ≤512, read-back, exact membership on the seeded set, owned target disposal) and add schema fields additively.
- Whether M4 bytes are added to the scenario record or a side report.
- Report layout under `reports/`.

## 9. Human Owner Checkpoint

Stop here. The following need explicit Owner approval before anything runs or changes:

1. Approval of this design and the §6 thresholds (or revised thresholds).
2. Approval to add the test-side harness extensions (M1 generator, M3 job, M4 read-only byte capture).
3. Approval to execute M1–M4 (smoke + small; medium/large only for offline M1).
4. Whether M5 (real provider) is authorized, and the fast-provider throughput assumption to use for `T_proj`.

No review cycle, Issue edit, commit, PR or follow-on task is started by this document.

## 10. Owner notes (APPROVE_WITH_NOTES, 2026-12-09)

Human Owner disposition: design APPROVE_WITH_NOTES; harness implementation and M1–M4 execution APPROVED; M5 real-provider execution and shared-cache implementation NOT APPROVED. The notes below amend §5–§6 and take precedence over them.

### F-001 — Measurement fidelity

- M3 compares **cold and seeded runs on the same changed target manifest B** (identical manifest digest, both on fresh owned stores created the same way).
- The seed set is the intersection of **Source A's actual effective cache** (keys read from A's settled `embedding_cache`) and B's required keys, not A's manifest-derived keys.
- Per-key checks from runtime events (`keyDigest = sha256(cacheKey)`): no seeded key is submitted to the provider or observed as a miss; no miss key is missing from provider input (未共有キーの入力欠落); no provider input lacks a corresponding miss; every expected-unshared key reaches the provider.
- Provider-submitted **occurrences** and **unique keys** are reported separately.
- Because #383 deduplicates only within one window, exact equality of `submittedInputs` and `M_exp` is **not** a validity condition; key-set equality (unique submitted keys = expected-unshared keys) is.

### F-002 — Decision criteria (replaces §6)

| Decision | Condition |
| --- | --- |
| ADOPT | On a representative changed worktree `R ≥ 50%`, and the saving justifies implementation and operating cost |
| CONDITIONAL_ADOPT | `20% ≤ R < 50%`, or effective only for specific providers / environments |
| HOLD | Evidence needed for the decision is insufficient |
| DEFER | `R < 20%` or otherwise insufficient return at present |
| REJECT | Compatibility, worktree isolation or data integrity is shown not to be maintainable |

Same-commit `R ≥ 95%`, `R ≥ 80%` at 10% change and `≥ 300 s` saved are desirable targets, not unconditional requirements. Cumulative savings across multiple worktrees are evaluated as well.

### F-003 — Capacity and overhead

- Report JSON payload bytes (`SUM(length(vector))`) separately from SQLite file bytes (db + WAL + SHM, page and freelist bytes).
- Account for capacity growth when a shared cache coexists with retained per-worktree L2.
- 128 → 1024 dimension capacity conversion is an explicit estimate.
- Cache seed time is not treated as a future shared-cache read time.
- Capacity growth or seed overhead alone does not mechanically produce REJECT.

### Approved execution scope

- M0 reuse only; M1 offline for all profiles (medium/large offline only, bounded time); M2 smoke + small existing runner; M3 changed-target cold vs seeded on smoke/small; M4 read-only capacity. No medium/large runtime benchmark, no real Ollama/remote provider request.
- `T_proj` rates: local CPU bge-m3 3.23 inputs/s (historical measurement); remote slow 10, remote fast 100, remote very fast 1000 inputs/s (assumptions). Projected and measured times are reported separately.
