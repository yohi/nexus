# Embedding Autotune (experimental)

[日本語](autotune.ja.md)

`nexus autotune` benchmarks CPU inference on local Ollama using synthetic inputs and recommends thread settings without changing the current model. It may load the model and consume CPU and memory. It never runs during normal Nexus startup, opens existing indexes or embedding caches, or changes/saves configuration.

## Supported environment and preparation

The MVP targets **trusted, operator-managed local Ollama CPU-only inference**. `--trust-local-ollama` is the operator's attestation that the endpoint is trusted, the model is local, external transfers are disabled (for example by disabling cloud features), and model loading and CPU/memory load are permitted. Without the attestation, inference is not performed. The attestation is not independent proof of safety.

Autotune connects directly to HTTP on loopback, without environment proxies or redirects. It checks model presence and available remote metadata through `/api/tags`, refuses cloud models, and never pulls models automatically. It stops if GPU use is observed. When CPU/GPU usage cannot be confirmed, it reports UNKNOWN and relies on the operator's attestation without treating it as an observation. Remote Ollama, OpenAI-compatible providers, and Bedrock are out of scope.

Follow the Ollama FAQ on [disabling cloud features](https://github.com/ollama/ollama/blob/main/docs/faq.mdx#how-do-i-disable-ollama-cloud-features): the operator sets `OLLAMA_NO_CLOUD=1` on the service or `{"disable_ollama_cloud": true}` in `~/.ollama/server.json` and restarts Ollama. See also the [authentication reference](https://github.com/ollama/ollama/blob/main/docs/api/authentication.mdx). Autotune neither changes these settings nor restarts Ollama, and does not independently verify cloud disablement, server identity, or server egress. Fully defending against a malicious local service, administrator, or listener replacement is outside the threat model.

Configuration follows normal local Nexus file/environment precedence. Server-side CPU affinity, cgroup and memory limits remain unknown; client-side observations alone cannot establish Ollama safety or optimality. The project root is selected in order: `--project-root <path>`, `NEXUS_PROJECT_ROOT`, current directory. Relative paths are resolved from the current directory.

## Run

```bash
nexus autotune --trust-local-ollama
nexus autotune --trust-local-ollama --profile eco
nexus autotune --trust-local-ollama --profile balanced --format json > autotune.json
nexus autotune --trust-local-ollama --profile fast --tune-batch --max-seconds 300
nexus autotune --trust-local-ollama --format shell
```

The `eco`, `balanced` and `fast` profiles use 25%, 50% and 100% of detected client CPU constraints as thread-candidate guidance, not enforced utilization guarantees. Threads above the existing cap of 16 are not measured. `--tune-batch` adds load and runs only when requested. `--max-seconds` accepts 1–3600 seconds (default 300).

If a recommendation exists, `--format shell` prints candidate `export` statements. Inspect them and apply only the desired settings manually in the relevant shell. It prints no values when a recommendation is unavailable and never applies changes automatically.

```bash
nexus autotune --trust-local-ollama --format shell > /tmp/nexus-autotune.env
cat /tmp/nexus-autotune.env
# Review the contents before applying anything manually.
```

## Measurement and decision

Autotune uses 32 deterministic synthetic code inputs instead of a real repository, with a warm-up followed by three measurements per condition. Input auto-truncation is disabled. It bounds overall deadline, request timeout, concurrency, input count/size, and response size. It does not bypass the shared Ollama global lock if acquisition fails. Client cancellation does not guarantee that server-side inference stops.

Failed/incomplete runs, invalid vectors or dimensions, and excessively variable conditions are excluded from recommendations. Among conditions with median throughput at least 95% of the fastest, prefer the current setting if equivalent, otherwise smaller resource use. The 5% policy is operational, not a statistical significance claim. Stop on observed high CPU, memory or I/O pressure. These are short synthetic measurements, not guarantees of real indexing performance or retrieval quality.

The tool does not optimize or change model, dimensions, chunk size/concurrency, batch window, storage, vector store or LSP. Threads participate in existing embedding compatibility identity; changing them can cause cache misses. The cache identity contract remains unchanged (see [SPEC](../SPEC.md#43-storage)).

## JSON schema version 1

`--format json` emits exactly one JSON object on stdout. Fields include `schema_version`, `nexus_version`, `result`, `profile`, `trust`, `hardware`, `execution_constraints`, `current_config`, `benchmark_policy`, `benchmark_results`, `recommendation`, `decision_reasons`, `expected_effect`, `limitations`, `warnings`, and `applied`. The operator attestation is `trust.owner_attested`; `server_identity` and `server_egress` are `NOT_INDEPENDENTLY_VERIFIED`. Unknown Ollama-side constraints are `UNKNOWN`; `recommendation` is null if no recommendation is available. Benchmark results contain conditions, measured seconds, median/min/max, inputs/sec and variation. Credentials and input text are excluded. `applied` is always false.

Result states: `RECOMMENDED`, `KEEP_CURRENT`, `INSUFFICIENT_EVIDENCE`, `UNSUPPORTED_ENVIRONMENT`, `HOST_BUSY_STOP`, `BUDGET_EXHAUSTED`, and `BENCHMARK_FAILED`.

## Optional LLM analysis

No LLM is required to choose the recommendation. Before sharing JSON with an external service, confirm permission to disclose model and hardware information. An optional analysis request is:

> Explain this Autotune JSON's result, number of measurements, medians and variation, UNKNOWN execution constraints, and cache-identity effects. Do not infer unmeasured performance or statistical significance; identify checks before applying settings.
