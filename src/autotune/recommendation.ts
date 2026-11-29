import { MAX_OLLAMA_NUM_THREAD } from '../config/index.js';

export type Profile = 'eco' | 'balanced' | 'fast';

export interface HardwareConstraints {
  logicalCpus?: number;
  affinityCpus?: number;
  quotaCpus?: number;
  cpusetCpus?: number;
}

export interface ThreadMeasurement {
  threads: number;
  seconds: number[];
  tokenCounts?: number[];
  gpuStatus?: 'CPU_OBSERVED' | 'UNKNOWN';
}

export type Recommendation =
  | { result: 'INSUFFICIENT_EVIDENCE' }
  | { result: 'KEEP_CURRENT' | 'RECOMMENDED'; threads: number; medianSeconds: number };

export function threadCandidates(constraints: HardwareConstraints, profile: Profile): number[] {
  const logical = constraints.logicalCpus;
  if (logical === undefined || !Number.isFinite(logical) || logical < 1) return [];
  const limits = [logical, constraints.affinityCpus, constraints.quotaCpus, constraints.cpusetCpus]
    .filter((value): value is number => value !== undefined && Number.isFinite(value) && value > 0);
  const capacity = Math.min(...limits);
  const fraction = profile === 'eco' ? 0.25 : profile === 'balanced' ? 0.5 : 1;
  const max = Math.max(1, Math.min(MAX_OLLAMA_NUM_THREAD, Math.floor(capacity * fraction)));
  return [...new Set([1, Math.max(1, Math.floor(max / 4)), Math.max(1, Math.floor(max / 2)), max])]
    .sort((a, b) => a - b);
}

export function validThreadMeasurement(measurement: ThreadMeasurement): { threads: number; medianSeconds: number } | undefined {
  if (!Number.isInteger(measurement.threads) || measurement.threads < 1 ||
      measurement.threads > MAX_OLLAMA_NUM_THREAD || measurement.seconds.length !== 3 ||
      measurement.seconds.some((value) => !Number.isFinite(value) || value <= 0)) return undefined;
  const sorted = [...measurement.seconds].sort((a, b) => a - b);
  const median = sorted[1]; const min = sorted[0]; const max = sorted[2];
  if (median === undefined || min === undefined || max === undefined || max > min * 1.5) return undefined;
  return { threads: measurement.threads, medianSeconds: median };
}

export function chooseThreads(measurements: ThreadMeasurement[], current: number): Recommendation {
  const valid = measurements.flatMap((measurement) => {
    const result = validThreadMeasurement(measurement);
    return result === undefined ? [] : [result];
  });
  if (valid.length === 0) return { result: 'INSUFFICIENT_EVIDENCE' };
  if (new Set(valid.map((entry) => entry.threads)).size < 2 && valid[0]?.threads !== current) {
    return { result: 'INSUFFICIENT_EVIDENCE' };
  }
  const best = Math.min(...valid.map((entry) => entry.medianSeconds));
  const eligible = valid.filter((entry) => entry.medianSeconds <= best / 0.95)
    .sort((a, b) => a.threads - b.threads || a.medianSeconds - b.medianSeconds);
  const currentEntry = eligible.find((entry) => entry.threads === current);
  if (currentEntry !== undefined) return { result: 'KEEP_CURRENT', ...currentEntry };
  const selected = eligible[0];
  return selected === undefined ? { result: 'INSUFFICIENT_EVIDENCE' } : { result: 'RECOMMENDED', ...selected };
}
