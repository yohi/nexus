import { loadConfig } from '../config/index.js';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Config } from '../types/index.js';
import { discoverHardware, type HardwareInfo } from './hardware.js';
import { runCondition, type ConditionOptions } from './benchmark.js';
import { chooseThreads, threadCandidates, validThreadMeasurement, type Profile, type ThreadMeasurement } from './recommendation.js';

type ResultStatus = 'RECOMMENDED' | 'KEEP_CURRENT' | 'INSUFFICIENT_EVIDENCE' |
  'UNSUPPORTED_ENVIRONMENT' | 'BUDGET_EXHAUSTED' | 'BENCHMARK_FAILED' | 'HOST_BUSY_STOP';
interface Options { profile: Profile; format: 'text' | 'json' | 'shell'; maxSeconds: number; tuneBatch: boolean; trustLocal: boolean; projectRoot?: string }
interface Dependencies {
  load?: () => Promise<Config>;
  hardware?: () => Promise<HardwareInfo>;
  benchmark?: (options: ConditionOptions) => Promise<ThreadMeasurement>;
  localService?: (endpoint: string, deadline: number) => Promise<boolean>;
}
export interface AutotuneResult {
  schema_version: 1;
  nexus_version: string;
  result: ResultStatus;
  profile: Profile;
  hardware: HardwareInfo | null;
  execution_constraints: { ollama: 'UNKNOWN' };
  current_config: { provider: string; model: string; dimensions: number | null; threads: number | undefined; batch_size: number | null; concurrency: number | null };
  benchmark_policy: {
    max_seconds: number; request_timeout_seconds: number; repetitions: number; tune_batch: boolean;
    max_thread_candidates: number; max_batch_candidates: number; max_inputs: number;
    max_input_characters: number; max_concurrent_requests: number; max_response_bytes: number;
    input_count: number; synthetic_input_version: string; max_condition_runs: number; retries: number;
  };
  benchmark_results: Array<ThreadMeasurement & {
    phase: 'threads' | 'batch'; batch_size: number; concurrency: number;
    median_seconds: number | null; min_seconds: number | null; max_seconds: number | null;
    inputs_per_second: number | null; variation: number | null;
    tokens_per_second: number | null;
    exclusion_reason: string | null;
  }>;
  recommendation: { threads: number; batch_size?: number; concurrency?: number } | null;
  decision_reasons: string[];
  expected_effect: { throughput_ratio_to_current: number | null; note: string };
  limitations: string[];
  warnings: string[];
  trust: {
    mode: 'OWNER_DECLARED_LOCAL_OLLAMA' | 'NOT_DECLARED'; owner_attested: boolean;
    direct_destination: 'LOOPBACK_ONLY' | 'NOT_CHECKED'; redirects_allowed: false; proxy_allowed: false;
    server_identity: 'NOT_INDEPENDENTLY_VERIFIED'; server_egress: 'NOT_INDEPENDENTLY_VERIFIED';
    server_execution_constraints: 'UNKNOWN';
  };
  applied: false;
}

function summarize(measurement: ThreadMeasurement, phase: 'threads' | 'batch', batchSize: number, concurrency: number) {
  const sorted = [...measurement.seconds].sort((a, b) => a - b);
  const min = sorted[0]; const median = sorted[1]; const max = sorted[2];
  const valid = sorted.length === 3 && min !== undefined && median !== undefined && max !== undefined &&
    sorted.every((value) => Number.isFinite(value) && value > 0);
  return {
    ...measurement, phase, batch_size: batchSize, concurrency,
    median_seconds: valid ? median : null, min_seconds: valid ? min : null, max_seconds: valid ? max : null,
    inputs_per_second: valid ? 32 / median : null, variation: valid ? (max - min) / median : null,
    tokens_per_second: valid && measurement.tokenCounts?.length === 3
      ? ([...measurement.tokenCounts].sort((a, b) => a - b)[1] ?? 0) / median : null,
    exclusion_reason: !valid ? 'INVALID_OR_INCOMPLETE' : max > min * 1.5 ? 'HIGH_VARIATION' : null,
  };
}

function parseOptions(args: string[]): Options {
  const options: Options = { profile: 'balanced', format: 'text', maxSeconds: 300, tuneBatch: false, trustLocal: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--tune-batch') { options.tuneBatch = true; continue; }
    if (arg === '--trust-local-ollama') { options.trustLocal = true; continue; }
    const value = args[++i];
    if (arg === '--profile' && (value === 'eco' || value === 'balanced' || value === 'fast')) options.profile = value;
    else if (arg === '--format' && (value === 'json' || value === 'shell' || value === 'text')) options.format = value;
    else if (arg === '--max-seconds' && value !== undefined && /^\d+$/.test(value) &&
      Number(value) >= 1 && Number(value) <= 3600) options.maxSeconds = Number(value);
    else if (arg === '--project-root' && value !== undefined && !value.startsWith('--')) options.projectRoot = value;
    else throw new Error(`Invalid autotune argument: ${arg ?? ''}`);
  }
  return options;
}

function localEndpoint(input: string | undefined): string | undefined {
  try {
    const url = new URL(input ?? 'http://127.0.0.1:11434');
    if (url.protocol !== 'http:' || url.username !== '' || url.password !== '' ||
        !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return undefined;
    if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
    return url.origin;
  } catch { return undefined; }
}

function hostIsBusy(hardware: HardwareInfo): boolean {
  const pressure = hardware.pressure;
  return [pressure.cpuSomeAvg10, pressure.memorySomeAvg10, pressure.ioSomeAvg10]
    .some((value) => value !== null && value >= 20);
}

function hasTimeForCondition(deadline: number, results: ThreadMeasurement[]): boolean {
  const durations = results.flatMap((entry) => entry.seconds).filter((value) => Number.isFinite(value) && value > 0);
  return durations.length === 0 || Date.now() + Math.max(...durations) * 4 * 1.25 * 1000 <= deadline;
}

function failureReason(error: unknown): string {
  if (error instanceof SyntaxError) return 'INVALID_JSON';
  if (!(error instanceof Error)) return 'UNKNOWN_FAILURE';
  if (error.message.includes('CPU-only')) return 'CPU_ONLY_UNCONFIRMED';
  if (error.message.includes('deadline')) return 'DEADLINE';
  if (error.message.includes('model mismatch')) return 'MODEL_MISMATCH';
  if (error.message.includes('Invalid embedding')) return 'INVALID_VECTOR_OR_DIMENSIONS';
  if (error.message.includes('exceeds limit')) return 'RESPONSE_TOO_LARGE';
  if (error.message.startsWith('Ollama HTTP')) return 'HTTP_ERROR';
  if (error.name === 'GlobalLockHeldError' || error.name === 'GlobalLockTimeoutError') return 'LOCK_UNAVAILABLE';
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return 'REQUEST_TIMEOUT_OR_ABORT';
  return 'BENCHMARK_ERROR';
}

function isUnsupportedEnvironmentError(error: unknown): boolean {
  return error instanceof Error && (error.message.includes('CPU-only') || error.message.includes('cloud model'));
}

class DeadlineError extends Error {}

async function withinDeadline<T>(promise: Promise<T>, deadline: number): Promise<T> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new DeadlineError();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new DeadlineError()), remaining); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function runAutotune(args: string[], deps: Dependencies = {}): Promise<AutotuneResult> {
  const options = parseOptions(args);
  const deadline = Date.now() + options.maxSeconds * 1000;
  const packageInfo: unknown = createRequire(import.meta.url)('../../package.json');
  const version = typeof packageInfo === 'object' && packageInfo !== null && 'version' in packageInfo &&
    typeof packageInfo.version === 'string' ? packageInfo.version : 'UNKNOWN';
  const result: AutotuneResult = {
    schema_version: 1, nexus_version: version, result: 'INSUFFICIENT_EVIDENCE', profile: options.profile,
    hardware: null, execution_constraints: { ollama: 'UNKNOWN' },
    current_config: { provider: 'UNKNOWN', model: 'UNKNOWN', dimensions: null,
      threads: undefined, batch_size: null, concurrency: null },
    benchmark_policy: {
      max_seconds: options.maxSeconds, request_timeout_seconds: 60, repetitions: 3, tune_batch: options.tuneBatch,
      max_thread_candidates: 4, max_batch_candidates: 4, max_inputs: 32, max_input_characters: 2000,
      max_concurrent_requests: 2, max_response_bytes: 8 * 1024 * 1024, input_count: 32,
      synthetic_input_version: 'nexus-autotune-v1', max_condition_runs: 32, retries: 0,
    },
    benchmark_results: [], recommendation: null, decision_reasons: [],
    expected_effect: { throughput_ratio_to_current: null, note: 'Observed synthetic-input performance only; not an indexing prediction.' },
    limitations: [
      'Ollama service CPU affinity and cgroup limits are unknown; client limits do not guarantee server safety.',
      'The operator declares that the Ollama service and its cloud settings are trusted; server identity and egress are not independently verified.',
      'Cancellation does not guarantee Ollama inference stops.',
      'A five percent threshold is a policy, not statistical significance.',
      'Changing threads changes embedding cache identity and may cause cache misses.',
    ],
    warnings: [], applied: false,
    trust: {
      mode: options.trustLocal ? 'OWNER_DECLARED_LOCAL_OLLAMA' : 'NOT_DECLARED', owner_attested: options.trustLocal,
      direct_destination: 'NOT_CHECKED', redirects_allowed: false, proxy_allowed: false,
      server_identity: 'NOT_INDEPENDENTLY_VERIFIED', server_egress: 'NOT_INDEPENDENTLY_VERIFIED',
      server_execution_constraints: 'UNKNOWN',
    },
  };
  let config: Config;
  try {
    const rawRoot = (options.projectRoot ?? process.env.NEXUS_PROJECT_ROOT ?? '').trim();
    config = await withinDeadline((deps.load ?? (() => loadConfig({ projectRoot: rawRoot ? path.resolve(rawRoot) : process.cwd() })))(), deadline);
  } catch (error) {
    if (!(error instanceof DeadlineError)) throw error;
    result.result = 'BUDGET_EXHAUSTED'; result.decision_reasons.push('Deadline expired while loading configuration.');
    return result;
  }
  const current = config.embedding;
  result.current_config = { provider: current.provider, model: current.model, dimensions: current.dimensions,
    threads: current.ollamaNumThread, batch_size: current.batchSize, concurrency: current.maxConcurrency };
  const endpoint = localEndpoint(current.baseUrl);
  if (current.provider !== 'ollama' || endpoint === undefined) {
    result.result = 'UNSUPPORTED_ENVIRONMENT';
    result.decision_reasons.push('Only local CPU-only Ollama is supported.');
    return result;
  }
  result.trust.direct_destination = 'LOOPBACK_ONLY';
  if (!options.trustLocal) {
    result.result = 'UNSUPPORTED_ENVIRONMENT';
    result.decision_reasons.push('Pass --trust-local-ollama after confirming the local service and its cloud settings.');
    return result;
  }
  let localService: boolean;
  try { localService = await withinDeadline((deps.localService ?? (() => Promise.resolve(true)))(endpoint, deadline), deadline); }
  catch (error) {
    if (!(error instanceof DeadlineError)) throw error;
    result.result = 'BUDGET_EXHAUSTED'; return result;
  }
  if (!localService) {
    result.result = Date.now() >= deadline ? 'BUDGET_EXHAUSTED' : 'UNSUPPORTED_ENVIRONMENT';
    result.decision_reasons.push('Local service check refused the endpoint.');
    return result;
  }
  try { result.hardware = await withinDeadline((deps.hardware ?? discoverHardware)(), deadline); }
  catch (error) {
    if (!(error instanceof DeadlineError)) throw error;
    result.result = 'BUDGET_EXHAUSTED'; return result;
  }
  if (result.hardware.client.affinityCpus === undefined || result.hardware.client.quotaCpus === undefined ||
      result.hardware.client.cpusetCpus === undefined) {
    result.warnings.push('Some client CPU constraints are unknown; undiscovered restrictions are not enforced.');
  }
  if (result.hardware.pressure.cpuSomeAvg10 === null || result.hardware.pressure.memorySomeAvg10 === null ||
      result.hardware.pressure.ioSomeAvg10 === null) {
    result.warnings.push('Some host pressure metrics are unknown.');
  }
  if (hostIsBusy(result.hardware)) {
    result.result = 'HOST_BUSY_STOP';
    result.decision_reasons.push('Host pressure exceeds the conservative stop threshold.');
    return result;
  }
  const candidates = threadCandidates(result.hardware.client, options.profile).reverse();
  if (candidates.length === 0) {
    result.decision_reasons.push('Client CPU capacity is unknown.');
    return result;
  }
  const inputs = Array.from({ length: 32 }, (_, index) =>
    `// Synthetic deterministic benchmark ${index}\n` +
    'function compute(value: number): number { return value * 17 + 3; }\n'.repeat(12));
  const benchmark = deps.benchmark ?? runCondition;
  const baseline = current.ollamaNumThread;
  if (baseline !== undefined && baseline > 0 && baseline <= (candidates[0] ?? 0) && !candidates.includes(baseline)) {
    candidates.splice(Math.min(2, candidates.length), 0, baseline);
    if (candidates.length > 4) candidates.pop();
  }
  candidates.sort((a, b) => b - a);
  for (const [index, threads] of candidates.entries()) {
    if (index >= 2 && threads !== baseline) {
      const observations = result.benchmark_results;
      const valid = observations.flatMap((entry) => {
        const measurement = validThreadMeasurement(entry);
        return measurement === undefined ? [] : [measurement];
      });
      const lastEntry = observations[observations.length - 1];
      const last = lastEntry === undefined ? undefined : validThreadMeasurement(lastEntry);
      const best = Math.min(...valid.map((entry) => entry.medianSeconds));
      if (valid.length >= 2 && last !== undefined && last.medianSeconds > best / 0.95) {
        result.decision_reasons.push(`Skipped ${threads} threads after the lower-resource condition lost more than five percent.`);
        continue;
      }
    }
    if (Date.now() >= deadline || !hasTimeForCondition(deadline, result.benchmark_results)) {
      result.result = 'BUDGET_EXHAUSTED'; result.decision_reasons.push('Insufficient budget for another condition.'); return result;
    }
    if (index > 0) {
      let hardware: HardwareInfo;
      try { hardware = await withinDeadline((deps.hardware ?? discoverHardware)(), deadline); }
      catch (error) {
        if (!(error instanceof DeadlineError)) throw error;
        result.result = 'BUDGET_EXHAUSTED'; return result;
      }
      if (hostIsBusy(hardware)) {
        result.result = 'HOST_BUSY_STOP'; result.decision_reasons.push('Host pressure increased during benchmarking.'); return result;
      }
    }
    try {
      const batchSize = Math.min(16, Math.max(1, current.batchSize));
      const measurement = await benchmark({
        url: endpoint, model: current.model, dimensions: current.dimensions, threads,
        inputs, batchSize, concurrency: 1, deadline,
      });
      if (measurement.gpuStatus !== 'CPU_OBSERVED' && !result.warnings.includes('CPU/GPU execution is unknown; owner declaration is not an observation.')) {
        result.warnings.push('CPU/GPU execution is unknown; owner declaration is not an observation.');
      }
      result.benchmark_results.push(summarize(measurement, 'threads', batchSize, 1));
    } catch (error) {
      if (Date.now() >= deadline || (error instanceof Error && error.message.includes('deadline'))) result.result = 'BUDGET_EXHAUSTED';
      else if (isUnsupportedEnvironmentError(error)) result.result = 'UNSUPPORTED_ENVIRONMENT';
      else result.result = 'BENCHMARK_FAILED';
      result.decision_reasons.push(`Threads ${threads}: ${failureReason(error)}.`);
      return result;
    }
  }
  const selection = chooseThreads(result.benchmark_results, current.ollamaNumThread ?? 0);
  result.result = selection.result;
  if (selection.result !== 'INSUFFICIENT_EVIDENCE') {
    result.recommendation = { threads: selection.threads };
    if (!options.tuneBatch) {
      const currentMeasurement = result.benchmark_results.find((entry) =>
        entry.threads === current.ollamaNumThread && entry.batch_size === current.batchSize &&
        entry.concurrency === current.maxConcurrency && entry.exclusion_reason === null && entry.median_seconds !== null);
      if (currentMeasurement !== undefined && currentMeasurement.median_seconds !== null) {
        result.expected_effect.throughput_ratio_to_current = currentMeasurement.median_seconds / selection.medianSeconds;
      }
    }
    result.decision_reasons.push('Selected a stable condition within five percent of the fastest median.');
  }
  if (options.tuneBatch && result.recommendation !== null) {
    const discardRecommendation = () => {
      result.recommendation = null;
      result.expected_effect.throughput_ratio_to_current = null;
    };
    const conditions = [{ batch: 16, concurrency: 1 }, { batch: 32, concurrency: 1 }, { batch: 16, concurrency: 2 }];
    if (current.batchSize >= 1 && current.batchSize <= 64 && current.maxConcurrency >= 1 && current.maxConcurrency <= 2 &&
        (current.maxConcurrency === 1 || current.batchSize < inputs.length) &&
        !conditions.some((value) => value.batch === current.batchSize && value.concurrency === current.maxConcurrency)) {
      conditions.unshift({ batch: current.batchSize, concurrency: current.maxConcurrency });
    }
    for (const condition of conditions) {
      if (Date.now() >= deadline || !hasTimeForCondition(deadline, result.benchmark_results)) {
        result.result = 'BUDGET_EXHAUSTED'; discardRecommendation();
        result.decision_reasons.push('Insufficient budget for another condition.'); return result;
      }
      let hardware: HardwareInfo;
      try { hardware = await withinDeadline((deps.hardware ?? discoverHardware)(), deadline); }
      catch (error) {
        if (!(error instanceof DeadlineError)) throw error;
        result.result = 'BUDGET_EXHAUSTED'; discardRecommendation(); return result;
      }
      if (hostIsBusy(hardware)) {
        result.result = 'HOST_BUSY_STOP'; discardRecommendation();
        result.decision_reasons.push('Host pressure increased during benchmarking.'); return result;
      }
      try {
        const measurement = await benchmark({
          url: endpoint, model: current.model, dimensions: current.dimensions, threads: selection.result === 'INSUFFICIENT_EVIDENCE' ? 1 : selection.threads,
          inputs, batchSize: condition.batch, concurrency: condition.concurrency, deadline,
        });
        if (measurement.gpuStatus !== 'CPU_OBSERVED' && !result.warnings.includes('CPU/GPU execution is unknown; owner declaration is not an observation.')) {
          result.warnings.push('CPU/GPU execution is unknown; owner declaration is not an observation.');
        }
        result.benchmark_results.push(summarize(measurement, 'batch', condition.batch, condition.concurrency));
      } catch (error) {
        result.result = Date.now() >= deadline || (error instanceof Error && error.message.includes('deadline'))
          ? 'BUDGET_EXHAUSTED' : isUnsupportedEnvironmentError(error) ? 'UNSUPPORTED_ENVIRONMENT' : 'BENCHMARK_FAILED';
        discardRecommendation();
        result.decision_reasons.push(`Batch ${condition.batch}, concurrency ${condition.concurrency}: ${failureReason(error)}.`);
        return result;
      }
    }
    const batchResults = result.benchmark_results.filter((entry) => entry.phase === 'batch').flatMap((entry) => {
      const values = [...entry.seconds].sort((a, b) => a - b);
      const min = values[0]; const median = values[1]; const max = values[2];
      return values.length === 3 && min !== undefined && median !== undefined && max !== undefined &&
        values.every((value) => Number.isFinite(value) && value > 0) && max <= min * 1.5 ? [{ ...entry, median }] : [];
    });
    if (batchResults.length < 2) {
      result.result = 'INSUFFICIENT_EVIDENCE'; discardRecommendation(); return result;
    }
    const fastest = Math.min(...batchResults.map((entry) => entry.median));
    const eligible = batchResults.filter((entry) => entry.median <= fastest / 0.95)
      .sort((a, b) => a.concurrency - b.concurrency || a.batch_size - b.batch_size);
    const chosen = eligible.find((entry) => entry.batch_size === current.batchSize && entry.concurrency === current.maxConcurrency) ?? eligible[0];
    if (chosen !== undefined) {
      result.recommendation.batch_size = chosen.batch_size;
      result.recommendation.concurrency = chosen.concurrency;
      if (chosen.batch_size !== current.batchSize || chosen.concurrency !== current.maxConcurrency) {
        result.result = 'RECOMMENDED';
      }
      const validMedian = (entry: AutotuneResult['benchmark_results'][number]): number | undefined =>
        entry.exclusion_reason === null && entry.median_seconds !== null ? entry.median_seconds : undefined;
      const currentMeasurement = result.benchmark_results.find((entry) =>
        entry.phase === 'batch' && entry.threads === current.ollamaNumThread && entry.batch_size === current.batchSize &&
        entry.concurrency === current.maxConcurrency);
      const selectedMeasurement = result.benchmark_results.find((entry) =>
        entry.phase === 'batch' && entry.threads === result.recommendation?.threads && entry.batch_size === chosen.batch_size &&
        entry.concurrency === chosen.concurrency);
      const currentMedian = currentMeasurement === undefined ? undefined : validMedian(currentMeasurement);
      const selectedMedian = selectedMeasurement === undefined ? undefined : validMedian(selectedMeasurement);
      result.expected_effect.throughput_ratio_to_current =
        currentMedian === undefined || selectedMedian === undefined ? null : currentMedian / selectedMedian;
    }
  }
  return result;
}

export async function main(args: string[], deps: Dependencies = {}): Promise<void> {
  if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
    process.stdout.write('Usage: nexus autotune --trust-local-ollama [--project-root <path>] [--profile eco|balanced|fast] [--format text|json|shell] [--tune-batch] [--max-seconds 1..3600]\n');
    return;
  }
  const options = parseOptions(args);
  const result = await runAutotune(args, deps);
  if (options.format === 'json') process.stdout.write(`${JSON.stringify(result)}\n`);
  else if (options.format === 'shell') {
    if (result.recommendation !== null) {
      process.stdout.write(`export NEXUS_OLLAMA_NUM_THREAD=${result.recommendation.threads}\n`);
      if (result.recommendation.batch_size !== undefined && result.recommendation.concurrency !== undefined) {
        process.stdout.write(`export NEXUS_EMBEDDING_BATCH_SIZE=${result.recommendation.batch_size}\nexport NEXUS_EMBEDDING_MAX_CONCURRENCY=${result.recommendation.concurrency}\n`);
      }
      process.stderr.write(`${[...result.warnings, ...result.limitations].join('\n')}\n`);
    }
    else process.stderr.write(`Autotune: ${result.result}; no recommendation.\n`);
  } else {
    const recommendation = result.recommendation;
    process.stdout.write(`Autotune: ${result.result}\n` +
      (recommendation === null ? '' : `Threads: ${recommendation.threads}\n` +
        (recommendation.batch_size === undefined ? '' : `Batch: ${recommendation.batch_size}; concurrency: ${recommendation.concurrency}\n`)) +
      `${result.decision_reasons.join('\n')}\n${[...result.warnings, ...result.limitations].join('\n')}\n`);
  }
}
