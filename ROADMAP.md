# Nexus Roadmap

Future target state and planned work, not the authority for current runtime behavior. See [SPEC.md](SPEC.md), [CHANGELOG.md](CHANGELOG.md) and the current issue-level status in [#340](https://github.com/yohi/nexus/issues/340).

## Implemented foundation (v3.0.0)

- Standalone stdio and managed local Streamable HTTP; independent worktree storage and writer admission.
- Semantic, grep and hybrid retrieval, structured symbol retrieval, opt-in trusted TS/JS LSP navigation.
- Local metrics/dashboard/aggregator, embedding autotune and opt-in repository-scoped immutable embedding cache.
- Managed Remote pilot: separate authenticated read-only single-workspace service at an approved commit. [Released contract](docs/remote/eternal-integration-contract.md). Implementation #389 closed; actual deployment and cost eligibility remain unverified.

## Active operational integration

[**Eternal #2**](https://github.com/yohi/eternal/issues/2) consumes the pinned upstream deployment contract. [#392](https://github.com/yohi/nexus/issues/392) tracks pre-rollout evidence and accepted design limitations. Keep the existing Eternal first-service decision (ChronosGraph) unless the Owner changes it. Do not bypass local loopback or automatically deploy on releases.

## Next product work

- [#286](https://github.com/yohi/nexus/issues/286): P1 canonical current-project index health visualization, within the broader [#321](https://github.com/yohi/nexus/issues/321) dashboard requirements. No new state machine, reindex button, remote monitoring, project switcher or automatic scope expansion.
- [#391](https://github.com/yohi/nexus/issues/391): independent P2 intermittent writer-lease-loss investigation; preserve fail-closed guarantees.
- [#354](https://github.com/yohi/nexus/issues/354): independent approved real TS/JS server verification. Real-server evidence remains distinct from stub/contract tests.
- [#393](https://github.com/yohi/nexus/issues/393): P3 local E2E environment investigation.

## Conditional future work

| Topic | Gate |
| --- | --- |
| [#301](https://github.com/yohi/nexus/issues/301) indexed text-search optimization | Representative measured latency and correctness evidence |
| [#303](https://github.com/yohi/nexus/issues/303) multi-runtime resources | Actual scaling/resource measurements |
| [#81](https://github.com/yohi/nexus/issues/81) Global Manager | Concrete bottleneck and explicit routing/ownership design; not a pilot dependency |
| Shared embedding cache default enablement | Separate Owner decision and required correctness/real-use evidence |
| Remote LSP, OAuth, working-tree and multi-workspace access | Separate authorization and demonstrated need |

[#330](https://github.com/yohi/nexus/issues/330) remains a separate routing/custodian matter.

## Historical cloud proposals

The previous roadmap proposed sync agents, D1/Vectorize/R2 storage adapters and a cloud-backed MCP service. They are **uncommitted future candidates**, not the v3 pilot architecture or active implementation tasks. Retain their original rationale in the [v3.0.0 roadmap snapshot](https://github.com/yohi/nexus/blob/fc695323a1ad2e5dfe547d9dfeb1bd17f5d8a535/ROADMAP.md). No automatic cloud adoption or public ingress is approved.

## Maintenance

Update normative behavior in SPEC and detailed references when implementation changes; keep release history in CHANGELOG and current priorities in #340. Preserve historical decisions and fixed evidence via [development history](docs/development-history.md). No roadmap entry authorizes implementation or rollout.
