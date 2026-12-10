# Nexus Observability Setup Guide

This guide covers local-mode metrics/dashboard/aggregator. Managed Remote disables metrics HTTP and aggregator registration; its health/readiness endpoints and private audit/indexer logs are documented in the [Eternal integration contract](../remote/eternal-integration-contract.md#health-and-readiness).

This guide describes how to configure Prometheus and Grafana to scrape merged metrics from the Nexus Aggregator.

For local retrieval/indexing measurements, see the
[performance baseline guide](performance-benchmarks.md).

## How it works

1. Multiple Nexus server processes register themselves with the Dashboard CLI's central Aggregator.
2. The Aggregator runs on port `9470` by default.
3. Scraping `localhost:9470/metrics` collects merged, label-isolated metrics from all registered processes.

## Local dashboard status data boundary

The TUI is a read-only view of the selected current project. The [shared index snapshot](../../src/server/tools/build-shared-index-status.ts) supplies non-provider index/vector statistics, skipped-file/DLQ count, pipeline progress and structured index state to both MCP index_status and the dashboard builder. The public MCP tool additionally calls PluginRegistry.healthCheck() and returns pluginHealth; do not route the dashboard through that tool. The [dashboard snapshot](../../src/server/tools/build-dashboard-index-status-snapshot.ts) instead adds providerStatus from the active provider name and runtime-known health cache. With no active name or matching observation, health is unknown and lastError is null. Registration is not evidence of health.

Dashboard GET /status reads the already-open runtime state; it is loopback-only, GET-only (405 for other methods, 404 for other paths in the endpoint handler), and returns status/snapshot or error JSON. It must not start indexing, call a provider, or initiate a health probe. Startup, polling, refresh, reconnect and error recovery must not generate extra embedding requests or billable health checks: this is why the dashboard does not reuse the active MCP pluginHealth path. Existing health probes elsewhere in the runtime are not disabled by this boundary.

[PluginRegistry](../../src/plugins/registry.ts) invalidates the named observation on re-registration and clears observations when switching the active provider. An asynchronous health check captures provider name and object before probing and caches the result only if both still match at completion. This is an identity check, not a generation token: switching away/back to the identical object or re-registering that same object is not independently distinguished. Treat cached health as a last-known observation, not a fresh probe or guarantee of current availability.

## Runtime discovery and polling

[Discovery](../../packages/dashboard/src/hooks/use-dashboard-endpoint-discovery.ts) uses an explicit fixed port without reading metrics.port, or reads the selected project's storage metrics.port at startup and every five seconds. If no valid endpoint is known, show runtime unavailable (initial requests can be waiting); do not launch a runtime or use an implicit fallback port. A missing/invalid port file after discovery retains the previous port for retries; both endpoints unavailable trigger immediate rediscovery in discovery mode. Fixed-port mode retries only that port.

[Polling](../../packages/dashboard/src/hooks/use-polled-endpoint.ts) starts only when enabled with a non-null port. Status and metrics are independent loopback requests (default 10 s and 2 s respectively), with a five-second request timeout and no overlapping requests per hook. Both fresh successful routes are required for connected; pending routes are waiting, a failed route is status_unavailable or metrics_unavailable, and both unavailable is runtime_unavailable. On failure current is cleared and the last successful response is retained only as stale diagnostic context, with success/error timestamps; consecutive failures preserve stale until recovery or endpoint reset. Endpoint/effect changes abort old polling, clear state and reset generation; successful recovery clears stale/error. Do not present stale values as current or assume absence/unknown means numeric zero. Abort/reset is the implemented mechanism, not a proof that every already-settled asynchronous callback is impossible. Status errors do not imply missing metrics, and vice versa.

The dashboard may display current state and short-term trends; external Prometheus/Grafana own long-term aggregation. Do not expand this contract into new UX requirements or a multi-project manager. [#286](https://github.com/yohi/nexus/issues/286) remains bounded index health work; [#321](https://github.com/yohi/nexus/issues/321) retains broader requirements/history. See [snapshot regression tests](../../tests/unit/server/tools/build-dashboard-index-status-snapshot.test.ts), [health-cache tests](../../tests/unit/plugins/registry-health-cache.test.ts) and [polling tests](../../packages/dashboard/tests/unit/hooks/use-dashboard-status.test.tsx).

## Prometheus Configuration

Add the following scrape configuration to your `prometheus.yml`:

```yaml
scrape_configs:
  - job_name: "nexus"
    scrape_interval: 10s
    static_configs:
      - targets: ["localhost:9470"]
```

## Grafana Dashboard Import

Import the JSON file at `docs/observability/grafana-dashboard.json` into Grafana:

1. Open Grafana Dashboard.
2. Click **Dashboards** -> **New** -> **Import**.
3. Upload `grafana-dashboard.json`.
4. Choose the appropriate Prometheus datasource. (Note: If the datasource variable does not resolve automatically, manually select your Prometheus datasource during import.)

## Metrics Index (Full Catalog)

| Metric Name                                 | Type      | Labels                                       | Description                                                       |
| ------------------------------------------- | --------- | -------------------------------------------- | ----------------------------------------------------------------- |
| `nexus_event_queue_size`                    | Gauge     | `project`, `pid`, `queue_id`                 | Current event queue size                                          |
| `nexus_event_queue_state`                   | Gauge     | `project`, `pid`, `queue_id`, `state`        | Current backpressure state (1 = active)                           |
| `nexus_event_queue_dropped_total`           | Counter   | `project`, `pid`, `queue_id`                 | Total dropped events due to overflow                              |
| `nexus_indexing_chunks_total`               | Counter   | `project`, `pid`                             | Total chunks indexed                                              |
| `nexus_reindex_duration_seconds`            | Histogram | `project`, `pid`, `full_rebuild`             | Duration of reindex runs                                          |
| `nexus_dlq_size`                            | Gauge     | `project`, `pid`, `dlq_id`                   | Current DLQ entry count                                           |
| `nexus_dlq_recovery_total`                  | Counter   | `project`, `pid`, `dlq_id`, `result`         | DLQ recovery sweep results                                        |
| `nexus_indexing_active`                     | Gauge     | `project`, `pid`                             | Whether indexing run is active (1 = active)                       |
| `nexus_indexing_processed_files`            | Gauge     | `project`, `pid`                             | Processed files count in current run                              |
| `nexus_indexing_total_files`                | Gauge     | `project`, `pid`                             | Total files to process in current run                             |
| `nexus_tool_calls_total`                    | Counter   | `project`, `pid`, `tool_name`, `status`      | Cumulative tool calls count                                       |
| `nexus_tool_duration_seconds`               | Histogram | `project`, `pid`, `tool_name`                | Latency distribution of tool calls                                |
| `nexus_search_results_hits`                 | Histogram | `project`, `pid`, `search_type`              | Hits count per search query                                       |
| `nexus_context_lines_fetched_total`         | Counter   | `project`, `pid`, `tool_name`                | Cumulative lines fetched by code viewer                           |
| `nexus_embedding_requests_total`            | Counter   | `project`, `pid`, `provider`, `status`       | Embedding provider requests count                                 |
| `nexus_embedding_duration_seconds`          | Histogram | `project`, `pid`, `provider`                 | Embedding request latency                                         |
| `nexus_embedding_batch_size`                | Histogram | `project`, `pid`, `provider`                 | Embedding request batch size distribution                         |
| `nexus_embedding_cache_lookups_total`       | Counter   | `project`, `pid`, `outcome`                  | Chunk cache outcomes: `l1_hit`, `l2_hit`, `shared_hit`, `miss`    |
| `nexus_shared_embedding_cache_*_total`      | Counter   | `project`, `pid`                             | Shared cache (#300) `rejected`/`published`/`publish_skipped`/…    |
| `nexus_shared_embedding_cache_bytes_total`  | Counter   | `project`, `pid`, `direction`                | Shared cache vector payload bytes (`read` / `published`)          |
| `nexus_shared_embedding_cache_state`        | Gauge     | `project`, `pid`, `state`                    | Shared cache tier state: `disabled`, `inactive`, `active`, …      |
| `nexus_structured_retrieval_outcomes_total` | Counter   | `project`, `pid`, `tool`, `status`           | Structured retrieval tool outcomes by status                      |
| `nexus_structured_parser_outcomes_total`    | Counter   | `project`, `pid`, `language`, `parse_status` | Structured parser outcomes by language and parse status           |
| `nexus_structured_context_tokens`           | Histogram | `project`, `pid`, `tool`, `measurement`      | Structured context token counts (`requested` / `actual`)          |
| `nexus_structured_budget_overflows_total`   | Counter   | `project`, `pid`, `tool`                     | Structured retrieval budget overflow counts (omitted imports)     |
| `nexus_structured_catalog_files`            | Gauge     | `project`, `pid`, `coverage`                 | Structured catalog file counts (`exact` / `degraded` / `pending`) |
| `nexus_structured_catalog_symbols`          | Gauge     | `project`, `pid`                             | Structured catalog symbol count                                   |
| `nexus_structured_catalog_coverage_files`   | Gauge     | `project`, `pid`                             | Structured catalog coverage ratio (exact files / total files)     |
