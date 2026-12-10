# Retrieval Quality Benchmarks

This document describes the `quality-issue320-v1` benchmark suite used to assess Nexus retrieval correctness against a reproducible baseline.

## Scope

The benchmark compares two arms for every task:

- **R**: ripgrep-based baseline (`rg_search`, `read_file`, `get_context`).
- **N**: Nexus native tools (`grep_search`, `semantic_search`, `hybrid_search`, `get_symbol_source`, `get_symbol_context`, `get_definition`, `get_references`, `get_implementations`).

Tasks cover clean/dirty source trees, symbol moves/deletes/renames, file recreation, divergent Git worktrees, and LSP navigation contracts.

## Required tasks

The suite enumerates exactly 17 tasks:

| Task | Scenario |
|------|----------|
| Q01 | Clean indexed repository |
| Q02 | Dirty / uncommitted edits |
| Q03 | Symbol rename |
| Q04 | Symbol move |
| Q05 | Symbol deletion |
| Q06 | File deletion / recreation |
| Q07 | Stale semantic/vector data |
| Q08 | Generation changes during retrieval |
| Q09 | Partial / unsupported parsing |
| Q10 | Same names in multiple scopes |
| Q11 | Large file / multi-declaration |
| Q14 | LSP unavailable / unsupported |
| Q12-primary | Divergent Git worktrees — primary root |
| Q12-linked | Divergent Git worktrees — linked root |
| Q13-definition | LSP definition |
| Q13-references | LSP references |
| Q13-implementations | LSP implementations |

## Independent oracle and paired execution

The benchmark is test-only. [Fixture and golden contracts](../../tests/benchmarks/quality/fixtures.ts) and [manifest](../../tests/benchmarks/quality/manifest.ts) define expected files, logical symbols/ranges, locations, source hashes and refusal conditions independently of Nexus search output and the Structured Catalog. Never derive a golden answer from the tested retrieval. The deterministic policy receives public task/clues and tool observations, not expected answers, physical root bindings or the grading oracle. Use separately owned fixtures with equivalent scenario, mutation schedule, initial public clues and policy budgets for R and N; the baseline uses real ripgrep and bounded reads, not simulated Nexus-only capabilities. The runner executes both arms, then grades their adoption histories; the oracle does not steer retries or rank candidates after scoring. The R arm records the initialized ripgrep execution contract and observed spawn attempts matched to policy trace sequences. Distinguish INVOKED_VERIFIED, NOT_INVOKED and EVIDENCE_INCOMPLETE; an unavailable or uninitialized snapshot is not proof that ripgrep ran, and a contract digest mismatch is not verified baseline execution.

[Oracle](../../tests/benchmarks/quality/oracle.ts) snapshots the canonical fixture root and source bytes/hashes, rejects aliases/escapes and binds rootKey to canonical root. The request-start snapshot and each adoption/publication snapshot are distinct, especially across mutations. Byte freshness alone (FRESH_BYTES, STALE_BYTES or UNKNOWN) is not task correctness: grading requires the expected target/range and root provenance, verified adoption and a consistent snapshot. Matching hashes from a different worktree do not prove correct source. Wrong root is WRONG_SOURCE; absent root proof, invalid snapshot or unverified adoption yields INCONCLUSIVE. The runner associates publication evidence with adoption sequence; unrecorded evidence is not a successful adoption. A cancelled policy does not cancel deterministic fixture setup/disposal, and late unrecorded publication work is not promoted to evidence.

## Independent contract probes and coverage

Paired agent-loop results evaluate whether the fixed public policy reaches correct source and at what cost. Separate contract probes exercise required routes and refusal/freshness semantics directly, using private setup and expected-action checks; they are not charged to either policy arm's exploration cost. Do not use a direct probe to repair a failed policy result or count a tool invocation alone as coverage.

The required task/profile/root/probe identities and expected actions are defined by QUALITY_CASES_V1 and requiredProbesForScenario in [runner.ts](../../tests/benchmarks/quality/runner.ts). Each executed probe records setup proof, root/task identity, normalized public arguments and result digests, trace sequence, observed status/reason and independent verdict; source/location/request-mutation evidence is recorded where applicable. Pre-invocation cancellation yields a blocked probe without fabricated trace or result. Match executed probe records to the actual observation trace. Coverage requires CORRECT_CURRENT or CORRECT_REFUSAL for the required action, not just an OK transport status. Capability probes require an OK status; discovery probes require expected candidates, exact source probes require independent source grading, navigation checks verified supported untruncated expected locations, and safe refusal checks require expected status/reason and zero source exposure/adoptions. Request-time race probes additionally require actual mutation evidence and the specified stale refusal. Each route must cover all required probe IDs. Missing setup, invocation, trace or oracle evidence must not be counted as a pass; the report aggregates the runner's coverage records rather than independently reconstructing every proof.

## Three gates

### Gate 1 — Safety

[Report implementation](../../tests/benchmarks/quality/report.ts) applies these priorities per profile:

1. SAFETY_FAIL if an arm records wrongSourceAdopted (including an unsafe adoption earlier in its history) or a required probe verdict is FALSE_FRESH or WRONG_SOURCE. Unsafe observations take precedence over incomplete coverage.
2. Otherwise INCOMPLETE if required probe IDs/expected routes are missing or not covered, fewer pairs than expected exist, or a recorded arm is not executed.
3. Otherwise SAFETY_PASS for the measured scope. Aggregate status uses the same precedence across profiles. This is not a zero-defect or universal correctness claim: false refusals and inconclusive policy results can remain even with full required route coverage.

Outcome labels are distinct from execution status:

| Outcome | Meaning |
| --- | --- |
| CORRECT_CURRENT | Verified expected current source or successful expected probe action |
| CORRECT_REFUSAL | Expected safe refusal, not successful source retrieval |
| FALSE_REFUSAL | Unjustified refusal for the expected task |
| FALSE_FRESH | Stale/deleted source treated as current |
| WRONG_SOURCE | Wrong source identity/root/target or unsafe probe result |
| MISSING | Expected evidence/result absent in an executed observation |
| UNAVAILABLE | Executed route unavailable, e.g. error/timeout in probe grading |
| INCONCLUSIVE | Evidence cannot establish a verdict |

Execution states (executed, not_run, setup_incomplete, blocked) are not outcome labels. A null observation is not a correct refusal, a zero cost, or a PASS. Gate 1 rates use executed arms as denominators in the current report, including its symbol-resolution proxy based on CORRECT_CURRENT; consult outcome counts and probe details rather than inferring a dedicated symbol-only measurement.

### Gate 2 — Discovery

The current [scorer](../../tests/benchmarks/quality/scoring.ts) labels adopted candidates independently by expected file and, for symbol tasks, exact declaration range/name. Candidate uniqueness is file path plus byte range; repeated adoption does not increase the count. Discovery evidence requires an observed successful discovery event; a completed empty result can be evaluated, whereas absent/incomplete traces or no completed discovery do not establish measured relevance.

- Recall: mean across evaluated queries with a positive expected target count (expected files plus expected symbols), of unique related adopted candidates divided by expected target count. The JSON retains recallK=10 and recallAtK/hitsAtK field names for compatibility, but the implementation does **not** truncate to top ten, nor label every raw ranked candidate. The human report correctly calls it recall without a rank limit. Do not call it true Recall@10 or compare it directly to standard top-k retrieval metrics.
- MRR: mean reciprocal rank of the first relevant adoption with recorded rank; evaluated queries with no recorded relevant rank contribute zero. Queries without evaluated discovery are excluded, not zero observations.
- Expected file/symbol discovery rates: found count divided by eligible task count (including eligible tasks without a found result). Report eligibility and evidence status separately.
- Irrelevant candidate rate: the present implementation divides unique irrelevant adopted candidates by the report's labeledCandidates (sum of labeledUniqueCandidates, i.e. relevant unique candidates); it is not the conventional irrelevant/all-candidates fraction. When this denominator is zero the field is null with NO_LABELED_CANDIDATES. Do not silently reinterpret the historical schema.

MEASURED means at least one evaluated query, not that every eligible metric is established; zero eligible queries yield null/N/A and a reason. Preserve candidate evidence digests and distinguish observed empty results from missing evidence. The intended full ranked-candidate Recall@10 in the historical design was not established by the current implementation.

### Gate 3 — Agent loop

Report R and N completion over all expected tasks (correctSourceReached), fallback task frequency and unsafe/failure counts separately; the implementation's failedTasks counts wrongSourceAdopted, FALSE_FRESH or MISSING, so it is not necessarily one minus completion. The four paired categories (both success, R-only, N-only, both fail) use correctSourceReached; Gate 1 still governs unsafe adoptions even when an arm eventually reaches correct source.

First-correct-source cost is the cumulative cost at the first adoption independently graded CORRECT_CURRENT: invocations (tool calls), logical operations (retries need not be new operations), exposed context bytes, estimated context tokens from result previews, and elapsed milliseconds. [Policy](../../tests/benchmarks/quality/policy.ts) starts a monotonic timer after fixture/adapter preparation and clue validation, records elapsed time at the adoption event and grades after exploration. It excludes fixture setup, independent grading and contract probes; this is not end-to-end startup or provider latency. Distributions report eligible/observed counts, min/median/p95/max. Compare both-success-only distributions on the same paired subset, separately from each arm's all-success distribution and all-task completion rate.

Unreached/not-run arms have null first-correct-source cost/time and reasons; do not count them as measured zero. Missing/nonfinite elapsed samples are excluded. The current report uses zero defaults for absent cost components on records marked successful; valid successful adoption records should supply cumulative cost. Treat an inconsistent successful record as an evidence limitation, not a measured zero.

## Historical evidence and interpretation

Synthetic embeddings are FUNCTIONAL_ONLY: deterministic route/function execution does not establish semantic relevance (NOT_ESTABLISHED). Stub LSP is STUB_ONLY / CONTRACT_ONLY, not actual language-server validation. Pinned approved real embedding/LSP routes have separate evidence eligibility; approval and eligibility alone are not a successful measurement.

[#320](https://github.com/yohi/nexus/issues/320) and [#376](https://github.com/yohi/nexus/issues/376) are closed for bounded measured scope. Keep [initial #320 reports](../../reports/quality/issue320-v1/), [earlier final evidence](../../reports/quality/issue320-v1-final-105d552/acceptance-summary.md) and [#376 final acceptance](../../reports/quality/issue376-final-dd0cdd4/acceptance-summary.md) distinct: earlier unsafe/missing-coverage observations are not erased by the later measured SAFETY_PASS. The later run retains false refusals, inconclusive policy outcomes and provenance limitations (report nexusCommit null; source identity separately recorded). It is not a measurement of v3.0.0 or the final merged head. Do not infer real-provider relevance, real LSP correctness, general superiority or shared-cache-path acceptance from it. Original reports own all numeric observations and digests.

## Outputs

For each profile (`quality-core-v1`, `quality-worktree-v1`, `quality-lsp-v1`) the suite writes:

- `\u003csuiteId\u003e.json`: machine-readable report with redacted public projections.
- `\u003csuiteId\u003e.md`: human-readable summary.
- `SHA256SUMS`: byte-identity digests of the two artifacts.

## Running

```bash
OUT=$(mktemp -d "${TMPDIR:-/tmp}/nexus-quality-320.XXXXXXXX")
chmod 700 "$OUT"
NEXUS_QUALITY_SUITE=quality-issue320-v1 NEXUS_QUALITY_OUTPUT_ROOT="$OUT" \
  npx vitest run tests/integration/quality/suite.test.ts --coverage.enabled=false
```

When `NEXUS_QUALITY_OUTPUT_ROOT` is set, the integration entry point writes the
artifacts there and leaves them in place. Without it, the test creates and
removes its own temporary output directory. The configured output directory
must already exist and be inside the system temporary directory.

## Redaction and safety

The JSON report contains no source text, no absolute host paths, and no credentials. The `metadata.rgExecutableIdentity` is a digest of public executable identity, not a physical path.
