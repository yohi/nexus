import { acquireGlobalLock, type GlobalLockHandle } from '../utils/global-lock.js';
import { Agent, request } from 'node:http';
import { Readable } from 'node:stream';

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 60_000;

const directLoopbackFetch: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input.toString());
  if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username !== '' || url.password !== '') throw new Error('Ollama endpoint is not local');
  const agent = new Agent({ keepAlive: false, proxyEnv: {} });
  return await new Promise<Response>((resolve, reject) => {
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      agent.destroy();
      reject(error);
    };
    const req = request(url, {
      method: init?.method ?? 'GET', agent,
      signal: init?.signal ?? undefined,
      headers: init?.method === 'POST' ? { 'content-type': 'application/json' } : {},
    }, (response) => {
      const status = response.statusCode ?? 500;
      if (status < 200 || status > 599) {
        response.destroy();
        req.destroy();
        fail(new Error('Ollama HTTP status outside the valid response range'));
        return;
      }
      if (status >= 300 && status < 400) {
        response.destroy();
        req.destroy();
        fail(new Error('Ollama redirect rejected'));
        return;
      }
      const stream = Readable.toWeb(response) as ReadableStream<Uint8Array>;
      settled = true;
      resolve(new Response(status === 204 || status === 205 || status === 304 ? null : stream, { status }));
    });
    req.on('error', fail);
    req.on('close', () => {
      if (!settled) fail(new Error('Ollama request closed before receiving a response'));
    });
    if (typeof init?.body === 'string') req.end(init.body);
    else req.end();
  });
};

export interface ConditionOptions {
  url: string;
  model: string;
  dimensions: number;
  threads: number;
  inputs: string[];
  batchSize: number;
  concurrency: number;
  deadline: number;
  requestTimeoutMs?: number;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  lock?: (signal: AbortSignal) => Promise<GlobalLockHandle>;
}

async function boundedJson(response: Response): Promise<unknown> {
  if (!response.ok || response.body === null) {
    void response.body?.cancel().catch(() => {});
    throw new Error(`Ollama HTTP ${response.status}`);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      const bytes: unknown = part.value;
      if (!(bytes instanceof Uint8Array)) throw new Error('Invalid response stream');
      size += bytes.byteLength;
      if (size > MAX_RESPONSE_BYTES) throw new Error('Ollama response exceeds limit');
      chunks.push(bytes);
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return JSON.parse(new TextDecoder().decode(data)) as unknown;
}

export async function runCondition(options: ConditionOptions): Promise<{ threads: number; seconds: number[]; tokenCounts?: number[]; gpuStatus: 'CPU_OBSERVED' | 'UNKNOWN' }> {
  if (!Number.isInteger(options.threads) || options.threads < 1 || options.threads > 16 ||
      !Number.isInteger(options.dimensions) || options.dimensions < 1 || options.dimensions > 8192 ||
      !Number.isInteger(options.batchSize) || options.batchSize < 1 || options.batchSize > 64 ||
      !Number.isInteger(options.concurrency) || options.concurrency < 1 || options.concurrency > 2 ||
      (options.requestTimeoutMs !== undefined && (!Number.isInteger(options.requestTimeoutMs) ||
        options.requestTimeoutMs < 1 || options.requestTimeoutMs > REQUEST_TIMEOUT_MS)) ||
      options.inputs.length < 1 || options.inputs.length > 32 ||
      options.inputs.some((text) => text.length < 1 || text.length > 2000)) throw new Error('Invalid benchmark bounds');
  if (/(?:-cloud|:cloud)(?::latest)?$/i.test(options.model)) throw new Error('Ollama cloud model is unsupported');
  const endpoint = new URL(options.url);
  if (endpoint.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(endpoint.hostname) ||
      endpoint.username !== '' || endpoint.password !== '') throw new Error('Ollama endpoint is not local');
  const remaining = options.deadline - Date.now();
  if (remaining <= 0) throw new Error('Benchmark deadline exhausted');
  const deadlineController = new AbortController();
  const timer = setTimeout(() => deadlineController.abort(new Error('Benchmark deadline exhausted')), remaining);
  const signal = options.signal === undefined ? deadlineController.signal : AbortSignal.any([options.signal, deadlineController.signal]);
  let lock: GlobalLockHandle | undefined;
  try {
    const acquire = options.lock ?? ((lockSignal: AbortSignal) => acquireGlobalLock('ollama', {
      retryMode: 'unlimited', timeoutMs: Math.max(1, options.deadline - Date.now()), signal: lockSignal,
    }));
    lock = await acquire(signal);
    if (signal.aborted) throw signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');
    const fetcher = options.fetcher ?? directLoopbackFetch;
    const tagsResponse = await fetcher(new URL('/api/tags', options.url), {
      method: 'GET', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS)]),
    });
    const tags = await boundedJson(tagsResponse);
    if (typeof tags !== 'object' || tags === null || !('models' in tags) || !Array.isArray(tags.models)) {
      throw new Error('Invalid Ollama model list');
    }
    const selected: unknown = tags.models.find((model: unknown) => typeof model === 'object' && model !== null &&
      'name' in model && typeof model.name === 'string' &&
      model.name.replace(/:latest$/, '') === options.model.replace(/:latest$/, ''));
    if (typeof selected !== 'object' || selected === null || !('size' in selected) ||
        typeof selected.size !== 'number' || selected.size <= 0) throw new Error('Ollama model not locally available');
    if (('remote_model' in selected && selected.remote_model !== undefined && selected.remote_model !== null && selected.remote_model !== '') ||
        ('remote_host' in selected && selected.remote_host !== undefined && selected.remote_host !== null && selected.remote_host !== '')) {
      throw new Error('Ollama cloud model is unsupported');
    }
    const observeGpu = async (): Promise<boolean> => {
      const status = await fetcher(new URL('/api/ps', options.url), {
        method: 'GET', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS)]),
      });
      let running: unknown = null;
      if (status.status >= 400) void status.body?.cancel().catch(() => {});
      else running = await boundedJson(status);
      const models: unknown[] = typeof running === 'object' && running !== null && 'models' in running &&
        Array.isArray(running.models) ? running.models as unknown[] : [];
      if (models.some((model: unknown) => typeof model === 'object' && model !== null &&
        'size_vram' in model && typeof model.size_vram === 'number' && model.size_vram > 0)) {
        throw new Error('CPU-only Ollama model execution cannot be verified: GPU observed');
      }
      return models.some((model: unknown) => typeof model === 'object' && model !== null &&
        'name' in model && typeof model.name === 'string' &&
        model.name.replace(/:latest$/, '') === options.model.replace(/:latest$/, '') && 'size' in model &&
        typeof model.size === 'number' && model.size > 0 && 'size_vram' in model && model.size_vram === 0);
    };
    let cpuObserved = await observeGpu();
    const batches: string[][] = [];
    for (let offset = 0; offset < options.inputs.length; offset += options.batchSize) {
      batches.push(options.inputs.slice(offset, offset + options.batchSize));
    }
    const run = async (): Promise<{ seconds: number; tokens: number | undefined }> => {
      if (signal.aborted || Date.now() >= options.deadline) throw new Error('Benchmark deadline exhausted');
      const start = performance.now();
      let next = 0;
      let tokens = 0;
      let tokenCountAvailable = true;
      const conditionAbort = new AbortController();
      const combined = AbortSignal.any([signal, conditionAbort.signal]);
      let firstFailure: { reason: unknown } | undefined;
      const worker = async (): Promise<void> => {
        while (next < batches.length) {
          const batch = batches[next++];
          if (batch === undefined || combined.aborted) throw new Error('Benchmark aborted');
          const requestSignal = AbortSignal.any([combined, AbortSignal.timeout(options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS)]);
          const response = await fetcher(new URL('/api/embed', options.url), {
            method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, signal: requestSignal,
            body: JSON.stringify({ model: options.model, input: batch, truncate: false, options: { num_thread: options.threads, num_gpu: 0 } }),
          });
          const payload = await boundedJson(response);
          if (typeof payload !== 'object' || payload === null || !('model' in payload) ||
              typeof payload.model !== 'string' || payload.model.replace(/:latest$/, '') !== options.model.replace(/:latest$/, '')) {
            throw new Error('Ollama model mismatch');
          }
          if (typeof payload !== 'object' || payload === null || !('embeddings' in payload) ||
              !Array.isArray(payload.embeddings) || payload.embeddings.length !== batch.length ||
              payload.embeddings.some((vector: unknown) => !Array.isArray(vector) || vector.length !== options.dimensions ||
                vector.some((value: unknown) => typeof value !== 'number' || !Number.isFinite(value)))) {
            throw new Error('Invalid embedding response');
          }
          if ('prompt_eval_count' in payload && typeof payload.prompt_eval_count === 'number' &&
              Number.isSafeInteger(payload.prompt_eval_count) && payload.prompt_eval_count >= 0) {
            tokens += payload.prompt_eval_count;
          } else tokenCountAvailable = false;
        }
      };
      await Promise.allSettled(Array.from({ length: Math.min(options.concurrency, batches.length) }, async () => {
        try { await worker(); } catch (error) {
          firstFailure ??= { reason: error };
          conditionAbort.abort();
          throw error;
        }
      }));
      if (firstFailure !== undefined) throw firstFailure.reason;
      return { seconds: (performance.now() - start) / 1000, tokens: tokenCountAvailable ? tokens : undefined };
    };
    const warmup = await run();
    cpuObserved = (await observeGpu()) && cpuObserved;
    const seconds: number[] = [];
    const tokenCounts: number[] = [];
    for (let i = 0; i < 3; i++) {
      const estimate = Math.max(warmup.seconds, ...seconds) * 1000 * 1.25;
      if (Date.now() + estimate > options.deadline) throw new Error('Benchmark deadline exhausted');
      const measurement = await run();
      cpuObserved = (await observeGpu()) && cpuObserved;
      seconds.push(measurement.seconds);
      if (measurement.tokens !== undefined) tokenCounts.push(measurement.tokens);
    }
    return { threads: options.threads, seconds, gpuStatus: cpuObserved ? 'CPU_OBSERVED' : 'UNKNOWN',
      ...(tokenCounts.length === 3 ? { tokenCounts } : {}) };
  } finally {
    deadlineController.abort();
    clearTimeout(timer);
    await lock?.release();
  }
}
