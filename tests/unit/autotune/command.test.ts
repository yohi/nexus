import { describe, expect, it, vi } from 'vitest';
import { main, runAutotune } from '../../../src/autotune/command.js';
import type { Config } from '../../../src/types/index.js';

const config = {
  embedding: { provider: 'ollama', model: 'mock', dimensions: 2, baseUrl: 'http://127.0.0.1:11434',
    ollamaNumThread: 4, batchSize: 16, maxConcurrency: 1 },
} as Config;

describe('autotune command', () => {
  it('refuses unsupported providers without contacting them', async () => {
    const result = await runAutotune([], {
      load: async () => ({ ...config, embedding: { ...config.embedding, provider: 'bedrock' } }),
      benchmark: async () => { throw new Error('must not run'); },
    });
    expect(result.result).toBe('UNSUPPORTED_ENVIRONMENT');
    expect(result.recommendation).toBeNull();
  });

  it('uses measured values and does not expose credentials in JSON', async () => {
    const result = await runAutotune(['--trust-local-ollama', '--profile', 'fast', '--format', 'json'], {
      load: async () => ({ ...config, embedding: { ...config.embedding, apiKey: 'secret' } }),
      hardware: async () => ({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 4 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
      }),
      localService: async () => true,
      benchmark: async (options) => ({ threads: options.threads, seconds: [10 / options.threads, 10 / options.threads, 10 / options.threads] }),
    });
    expect(result.result).toBe('KEEP_CURRENT');
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(result.recommendation).toMatchObject({ threads: 4 });
  });

  it('rejects invalid arguments before loading config', async () => {
    await expect(runAutotune(['--profile', 'turbo'], {
      load: async () => { throw new Error('must not load'); },
    })).rejects.toThrow('profile');
  });

  it('honors the deadline even if configuration loading never finishes', async () => {
    const result = await runAutotune(['--max-seconds', '1'], {
      load: async () => new Promise(() => {}),
    });
    expect(result.result).toBe('BUDGET_EXHAUSTED');
    expect(result.recommendation).toBeNull();
  }, 3000);

  it('does not start another condition when prior timing exceeds the remaining budget', async () => {
    const benchmark = vi.fn(async (options: { threads: number }) => ({ threads: options.threads, seconds: [1, 1, 1] }));
    const result = await runAutotune(['--trust-local-ollama', '--max-seconds', '1', '--profile', 'fast'], {
      load: async () => config, localService: async () => true,
      hardware: async () => ({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 4 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
      }),
      benchmark,
    });
    expect(result.result).toBe('BUDGET_EXHAUSTED');
    expect(benchmark).toHaveBeenCalledOnce();
    expect(result.recommendation).toBeNull();
  });

  it('tunes batching only when requested and skips concurrency for a single request', async () => {
    const measured: Array<{ batch: number; concurrency: number }> = [];
    const result = await runAutotune(['--trust-local-ollama', '--tune-batch', '--profile', 'fast'], {
      load: async () => config,
      hardware: async () => ({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 4 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
      }),
      localService: async () => true,
      benchmark: async (options) => {
        measured.push({ batch: options.batchSize, concurrency: options.concurrency });
        const seconds = 10 / options.threads;
        return { threads: options.threads, seconds: [seconds, seconds, seconds] };
      },
    });
    expect(result.recommendation).toMatchObject({ batch_size: 16, concurrency: 1 });
    expect(measured).toContainEqual({ batch: 16, concurrency: 2 });
    expect(measured).not.toContainEqual({ batch: 32, concurrency: 2 });
  });

  it('recomputes expected effect using the final selected batch settings', async () => {
    const result = await runAutotune(['--trust-local-ollama', '--tune-batch', '--profile', 'fast'], {
      load: async () => config,
      hardware: async () => ({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 4 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
      }),
      localService: async () => true,
      benchmark: async (options) => ({
        threads: options.threads,
        seconds: options.batchSize === 32 ? [1, 1, 1] : [2, 2, 2],
      }),
    });
    expect(result.recommendation).toMatchObject({ threads: 4, batch_size: 32, concurrency: 1 });
    expect(result.expected_effect.throughput_ratio_to_current).toBe(2);
  });

  it('uses the batch-phase measurement for the selected batch condition effect', async () => {
    let calls = 0;
    const result = await runAutotune(['--trust-local-ollama', '--tune-batch', '--profile', 'fast'], {
      load: () => Promise.resolve({
        ...config,
        embedding: { ...config.embedding, ollamaNumThread: 4, batchSize: 32, maxConcurrency: 1 },
      }),
      hardware: () => Promise.resolve({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 4 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
      }),
      localService: () => Promise.resolve(true),
      benchmark: (options) => {
        calls++;
        const seconds = calls <= 3 ? 2 : options.batchSize === 16 && options.concurrency === 1 ? 1 : 2;
        return Promise.resolve({ threads: options.threads, seconds: [seconds, seconds, seconds] });
      },
    });

    expect(result.recommendation).toMatchObject({ threads: 4, batch_size: 16, concurrency: 1 });
    expect(result.expected_effect.throughput_ratio_to_current).toBe(2);
  });

  it('keeps candidate threads in descending order when inserting the current setting', async () => {
    const measured: number[] = [];
    await runAutotune(['--trust-local-ollama', '--profile', 'fast'], {
      load: async () => ({ ...config, embedding: { ...config.embedding, ollamaNumThread: 3 } }),
      hardware: async () => ({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 24 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
      }),
      benchmark: async (options) => {
        measured.push(options.threads);
        const seconds = options.threads === 16 ? 1 : options.threads === 8 ? 1.02 : 1.03;
        return { threads: options.threads, seconds: [seconds, seconds, seconds] };
      },
    });
    expect(measured).toEqual([16, 8, 4, 3]);
  });

  it('keeps the current thread candidate when it replaces a lower candidate', async () => {
    const measured: number[] = [];
    await runAutotune(['--trust-local-ollama', '--profile', 'fast'], {
      load: async () => ({ ...config, embedding: { ...config.embedding, ollamaNumThread: 2 } }),
      hardware: async () => ({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 24 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
      }),
      benchmark: async (options) => {
        measured.push(options.threads);
        return { threads: options.threads, seconds: [1, 1, 1] };
      },
    });
    expect(measured).toEqual([16, 8, 4, 2]);
  });

  it.each([
    'CPU-only Ollama model execution cannot be verified: GPU observed',
    'Ollama cloud model is unsupported',
  ])('classifies batch %s errors as unsupported and clears the discarded thread effect', async (message) => {
    let calls = 0;
    const result = await runAutotune(['--trust-local-ollama', '--tune-batch', '--profile', 'fast'], {
      load: async () => config,
      hardware: async () => ({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 4 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
      }),
      localService: async () => true,
      benchmark: async (options) => {
        calls++;
        if (calls === 3) throw new Error(message);
        return { threads: options.threads, seconds: [10 / options.threads, 10 / options.threads, 10 / options.threads] };
      },
    });

    expect(calls).toBe(3);
    expect(result.result).toBe('UNSUPPORTED_ENVIRONMENT');
    expect(result.recommendation).toBeNull();
    expect(result.expected_effect.throughput_ratio_to_current).toBeNull();
  });

  it('clears the thread effect when batch tuning produces insufficient evidence', async () => {
    let calls = 0;
    const result = await runAutotune(['--trust-local-ollama', '--tune-batch', '--profile', 'fast'], {
      load: async () => config,
      hardware: async () => ({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 4 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
      }),
      localService: async () => true,
      benchmark: async (options) => {
        calls++;
        return { threads: options.threads, seconds: calls <= 3 ? [10 / options.threads, 10 / options.threads, 10 / options.threads] : [1] };
      },
    });

    expect(calls).toBe(5);
    expect(result.result).toBe('INSUFFICIENT_EVIDENCE');
    expect(result.recommendation).toBeNull();
    expect(result.expected_effect.throughput_ratio_to_current).toBeNull();
  });

  it.each([[1, 1, 10], [1, 1], [1, NaN, 1], [0, 1, 1]].map((values) => [values]))('does not prune using invalid measurement %s', async (invalid) => {
    const measured: number[] = [];
    await runAutotune(['--trust-local-ollama', '--profile', 'fast'], {
      load: async () => ({ ...config, embedding: { ...config.embedding, ollamaNumThread: 8 } }),
      hardware: async () => ({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 24 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
      }),
      benchmark: async (options) => {
        measured.push(options.threads);
        return { threads: options.threads, seconds: options.threads === 16 ? invalid : [2, 2, 2] };
      },
    });
    expect(measured).toContain(4);
  });

  it('still prunes slower valid lower-resource candidates', async () => {
    const measured: number[] = [];
    await runAutotune(['--trust-local-ollama', '--profile', 'fast'], {
      load: async () => ({ ...config, embedding: { ...config.embedding, ollamaNumThread: 8 } }),
      hardware: async () => ({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 24 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
      }),
      benchmark: async (options) => {
        measured.push(options.threads);
        const value = options.threads === 16 ? 1 : 2;
        return { threads: options.threads, seconds: [value, value, value] };
      },
    });
    expect(measured).toEqual([16, 8]);
  });

  it('fails closed when a loopback endpoint cannot be verified as a local Ollama service', async () => {
    const result = await runAutotune(['--trust-local-ollama'], {
      load: async () => config,
      localService: async () => false,
      benchmark: async () => { throw new Error('must not run'); },
    });
    expect(result.result).toBe('UNSUPPORTED_ENVIRONMENT');
  });

  it('never starts inference without explicit owner trust', async () => {
    const benchmark = vi.fn();
    const result = await runAutotune([], { load: async () => config, benchmark });
    expect(result.result).toBe('UNSUPPORTED_ENVIRONMENT');
    expect(benchmark).not.toHaveBeenCalled();
  });

  it('allows the owner-declared local mock while reporting the trust boundary', async () => {
    const result = await runAutotune(['--trust-local-ollama', '--profile', 'fast'], {
      load: async () => config,
      hardware: async () => ({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 4 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
      }),
      benchmark: async (options) => ({ threads: options.threads, seconds: [10 / options.threads, 10 / options.threads, 10 / options.threads] }),
    });
    expect(result.result).toBe('KEEP_CURRENT');
    expect(result.trust).toMatchObject({ owner_attested: true, direct_destination: 'LOOPBACK_ONLY',
      server_identity: 'NOT_INDEPENDENTLY_VERIFIED', server_egress: 'NOT_INDEPENDENTLY_VERIFIED' });
  });

  it('rejects non-loopback endpoints even with owner trust', async () => {
    const benchmark = vi.fn();
    const result = await runAutotune(['--trust-local-ollama'], {
      load: async () => ({ ...config, embedding: { ...config.embedding, baseUrl: 'http://192.0.2.1:11434' } }),
      benchmark,
    });
    expect(result.result).toBe('UNSUPPORTED_ENVIRONMENT');
    expect(benchmark).not.toHaveBeenCalled();
  });

  it.each(['http://user:password@127.0.0.1:11434', 'https://127.0.0.1:11434', 'not a url', 'http://example.com'])(
    'rejects an unsafe endpoint %s', async (baseUrl) => {
      const benchmark = vi.fn();
      const result = await runAutotune(['--trust-local-ollama'], {
        load: async () => ({ ...config, embedding: { ...config.embedding, baseUrl } }), benchmark,
      });
      expect(result.result).toBe('UNSUPPORTED_ENVIRONMENT');
      expect(benchmark).not.toHaveBeenCalled();
    },
  );

  it('pins localhost to 127.0.0.1 rather than resolving DNS', async () => {
    const seen: string[] = [];
    await runAutotune(['--trust-local-ollama', '--profile', 'fast'], {
      load: async () => ({ ...config, embedding: { ...config.embedding, baseUrl: 'http://localhost:11434' } }),
      hardware: async () => ({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 1 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
      }),
      benchmark: async (options) => {
        seen.push(options.url);
        return { threads: options.threads, seconds: [1, 1, 1] };
      },
    });
    expect(seen).toEqual(['http://127.0.0.1:11434']);
  });

  it('stops without inference when memory pressure is high', async () => {
    const result = await runAutotune(['--trust-local-ollama'], {
      load: async () => config, localService: async () => true,
      hardware: async () => ({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 4 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: 0, memorySomeAvg10: 25, ioSomeAvg10: 0 },
      }),
      benchmark: async () => { throw new Error('must not run'); },
    });
    expect(result.result).toBe('HOST_BUSY_STOP');
  });

  it('stops between measurements when pressure increases', async () => {
    let discoveries = 0;
    const result = await runAutotune(['--trust-local-ollama', '--profile', 'fast'], {
      load: async () => config, localService: async () => true,
      hardware: async () => ({
        os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
        totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 4 }, ollama: 'UNKNOWN',
        pressure: { cpuSomeAvg10: discoveries++ === 0 ? 0 : 25, memorySomeAvg10: 0, ioSomeAvg10: 0 },
      }),
      benchmark: async (options) => ({ threads: options.threads, seconds: [1, 1, 1] }),
    });
    expect(result.result).toBe('HOST_BUSY_STOP');
    expect(result.benchmark_results).toHaveLength(1);
    expect(result.recommendation).toBeNull();
  });

  it('keeps JSON on stdout and emits no shell values when unsupported', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const load = vi.fn(async () => ({ ...config, embedding: { ...config.embedding, provider: 'bedrock' as const } }));
    const deps = { load };
    try {
      await main(['--format', 'json'], deps);
      expect(load).toHaveBeenCalledOnce();
      expect(JSON.parse(String(stdout.mock.calls[0]?.[0]))).toMatchObject({ result: 'UNSUPPORTED_ENVIRONMENT' });
      expect(stderr).not.toHaveBeenCalled();
      stdout.mockClear();
      await main(['--format', 'shell'], deps);
      expect(stdout).not.toHaveBeenCalled();
      expect(stderr).toHaveBeenCalled();
    } finally {
      stdout.mockRestore(); stderr.mockRestore();
    }
  });

  it('emits only measured integers as shell exports', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      await main(['--trust-local-ollama', '--format', 'shell', '--profile', 'fast'], {
        load: async () => config, localService: async () => true,
        hardware: async () => ({
          os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
          totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 4 }, ollama: 'UNKNOWN',
          pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
        }),
        benchmark: async (options) => ({
          threads: options.threads, seconds: Array<number>(3).fill(10 / options.threads),
        }),
      });
      expect(stdout.mock.calls.map((call) => call[0]).join('')).toBe('export NEXUS_OLLAMA_NUM_THREAD=4\n');
    } finally { stdout.mockRestore(); }
  });

  it('shows the selected thread count in the default text output', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      await main(['--trust-local-ollama', '--profile', 'fast'], {
        load: async () => config, localService: async () => true,
        hardware: async () => ({
          os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
          totalMemoryBytes: 1000, availableMemoryBytes: 500, client: { logicalCpus: 4 }, ollama: 'UNKNOWN',
          pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
        }),
        benchmark: async (options) => ({ threads: options.threads, seconds: [10 / options.threads, 10 / options.threads, 10 / options.threads] }),
      });
      expect(stdout.mock.calls.map((call) => call[0]).join('')).toContain('Threads: 4');
    } finally { stdout.mockRestore(); }
  });
});
