# #300 shared embedding cache investigation evidence (2026-12-09)

These files are **investigation evidence**, not formal benchmark baselines. They are kept separate from
`docs/observability/benchmarks/`, which this investigation did not modify. Do not compare them with the
formal baselines without matching revision, host, cache state and sample counts.

- Design and Owner notes:
  [2026-12-09-nexus-300-shared-embedding-cache-investigation-design.md](https://github.com/yohi/nexus/blob/fc695323a1ad2e5dfe547d9dfeb1bd17f5d8a535/docs/superpowers/specs/2026-12-09-nexus-300-shared-embedding-cache-investigation-design.md)
- Owner disposition: investigation COMPLETE, ACCEPTED_WITH_LIMITATIONS; implementation value ADOPT.
- Revision: master `2b48e3e` plus the then-uncommitted benchmark-only harness under
  `tests/benchmarks/performance/investigation-300/` (`dirty: true` in M2 reports).
- Provider: synthetic `nexus-synthetic-sha256-v1`, 128 dimensions. No real provider request was made.
- Host load average about 2.4–2.8; OS cache uncontrolled; one sample per M3 condition.

| File | Phase | Producer |
| --- | --- | --- |
| `m1-offline-overlap.json` | M1 offline compatible-key overlap (smoke/small/medium/large) | `NEXUS_INVESTIGATION_300=m1 npx vitest run tests/benchmarks/performance/investigation-300` |
| `m2-smoke.json`, `m2-small.json` | M2 existing runner refresh after #383 | `npm run --silent test:perf -- --profile <p> --output …` |
| `m3-smoke.json`, `m3-small.json` | M3/M4 changed-target cold vs seeded, capacity | `NEXUS_INVESTIGATION_300=m3 NEXUS_INVESTIGATION_300_PROFILE=<p> npx vitest run …` |

## Headline results

| Change level (small) | Overlap O | Provider input reduction R | Seed fidelity |
| --- | ---: | ---: | --- |
| Same commit | 100% | 100% | valid |
| 1 modified / 1 added / 1 deleted | 97.95% | 97.95% | valid |
| 10% files modified | 90.04% | 90.04% | valid |
| 30% files modified | 70.12% | 70.12% | valid |

- Overlap is profile-independent at a fixed change ratio (medium/large offline: 90.03% / 70.08–70.09%).
- Cumulative reduction across N worktrees at 10% change: 45.0% (N=2), 60.0% (N=3), 72.0% (N=5).
- Synthetic wall-clock differences are within noise; provider time savings are projections only
  (avoided inputs ÷ 3.23 / 10 / 100 / 1000 inputs/s).
- JSON payload 2,638.5 bytes per entry at 128 dimensions; 1024-dimension figures are linear estimates.

## Limitations

The `modified` recipe variant rewrites every declaration in a file (likely conservative versus real edits);
fixtures are synthetic; targets of M3 are temporary non-Git projects; medium/large runtime scenarios and
real-provider timing were not measured; shared-store safety and access performance were not exercised.
