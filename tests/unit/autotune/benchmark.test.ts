import { describe, expect, it, vi } from 'vitest';
import { runCondition } from '../../../src/autotune/benchmark.js';

describe('bounded benchmark', () => {
  const inputs = ['one', 'two', 'three'];
  const tags = () => Response.json({ models: [{ name: 'mock', size: 100 }] });
  it('warms up separately and measures three runs without truncation', async () => {
    const requests: unknown[] = [];
    const fetcher: typeof fetch = async (url, init) => {
      if (String(url).endsWith('/api/tags')) return tags();
      if (String(url).endsWith('/api/ps')) return Response.json({ models: [{ name: 'mock:latest', size: 100, size_vram: 0 }] });
      const body = JSON.parse(String(init?.body)) as { input: string[] };
      requests.push(body);
      return Response.json({ model: 'mock', embeddings: body.input.map(() => [1, 2]), prompt_eval_count: body.input.length * 10 });
    };
    const result = await runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 2,
      inputs, batchSize: 2, concurrency: 1, deadline: Date.now() + 5000,
      fetcher, lock: async () => ({ release: async () => {} }),
    });
    expect(result.seconds).toHaveLength(3);
    expect(result.tokenCounts).toEqual([30, 30, 30]);
    expect(requests).toHaveLength(8);
    expect(requests.every((request) => (request as { truncate: boolean }).truncate === false)).toBe(true);
    expect(requests.every((request) => (request as { options: { num_gpu: number } }).options.num_gpu === 0)).toBe(true);
  });

  it('rejects oversized and dimension-mismatched responses and releases the lock', async () => {
    const release = vi.fn(async () => {});
    await expect(runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000,
      fetcher: async (url) => String(url).endsWith('/api/tags') ? tags() : String(url).endsWith('/api/ps')
        ? Response.json({ models: [{ name: 'mock', size: 100, size_vram: 0 }] })
        : Response.json({ embeddings: [[1], [1], [1]] }),
      lock: async () => ({ release }),
    })).rejects.toThrow();
    expect(release).toHaveBeenCalledOnce();
  });

  it('aborts requests when the overall deadline expires', async () => {
    await expect(runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 30,
      fetcher: async (url, init) => String(url).endsWith('/api/tags') ? tags() : String(url).endsWith('/api/ps')
        ? Response.json({ models: [{ name: 'mock', size: 100, size_vram: 0 }] })
        : new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }),
      lock: async () => ({ release: async () => {} }),
    })).rejects.toThrow();
  });

  it('times out an individual HTTP request before the overall deadline', async () => {
    const start = Date.now();
    await expect(runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000, requestTimeoutMs: 20,
      fetcher: async (_url, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('request timeout')), { once: true });
      }),
      lock: async () => ({ release: async () => {} }),
    })).rejects.toThrow('request timeout');
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('refuses inference when CPU-only execution cannot be verified', async () => {
    const calls: string[] = [];
    await expect(runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000,
      fetcher: async (url) => {
        calls.push(String(url));
        if (String(url).endsWith('/api/tags')) return tags();
        return Response.json({ models: [{ name: 'mock', size: 100, size_vram: 10 }] });
      },
      lock: async () => ({ release: async () => {} }),
    })).rejects.toThrow('CPU-only');
    expect(calls).toEqual(['http://127.0.0.1:11434/api/tags', 'http://127.0.0.1:11434/api/ps']);
  });

  it('refuses a server with another GPU-loaded model', async () => {
    await expect(runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000,
      fetcher: async () => Response.json({ models: [
        { name: 'mock', size: 100, size_vram: 0 }, { name: 'other', size: 100, size_vram: 50 },
      ] }),
      lock: async () => ({ release: async () => {} }),
    })).rejects.toThrow('CPU-only');
  });

  it('rejects cloud model metadata and never calls embed', async () => {
    const calls: string[] = [];
    await expect(runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000,
      fetcher: async (url) => {
        calls.push(String(url));
        if (String(url).endsWith('/api/tags')) return Response.json({ models: [
          { name: 'mock', size: 1, remote_model: 'other', remote_host: 'https://ollama.com' },
        ] });
        return Response.json({ models: [{ name: 'mock', size: 100, size_vram: 0 }] });
      },
      lock: async () => ({ release: async () => {} }),
    })).rejects.toThrow('cloud');
    expect(calls.every((url) => !url.endsWith('/api/embed'))).toBe(true);
  });

  it('does not pull or embed a missing model', async () => {
    const calls: string[] = [];
    await expect(runCondition({
      url: 'http://127.0.0.1:11434', model: 'missing', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000,
      fetcher: async (url) => { calls.push(String(url)); return Response.json({ models: [] }); },
      lock: async () => ({ release: async () => {} }),
    })).rejects.toThrow('not locally available');
    expect(calls).toEqual(['http://127.0.0.1:11434/api/tags']);
  });

  it('rejects an explicitly cloud-tagged model before acquiring the lock', async () => {
    const lock = vi.fn();
    await expect(runCondition({
      url: 'http://127.0.0.1:11434', model: 'gpt:120b-cloud', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000, lock,
    })).rejects.toThrow('cloud');
    expect(lock).not.toHaveBeenCalled();
  });

  it('runs with explicitly unknown GPU status when the local model is not loaded', async () => {
    const result = await runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000,
      fetcher: async (url) => String(url).endsWith('/api/tags') ? tags()
        : String(url).endsWith('/api/ps') ? Response.json({ models: [] })
          : Response.json({ model: 'mock', embeddings: [[1, 2], [1, 2], [1, 2]] }),
      lock: async () => ({ release: async () => {} }),
    });
    expect(result.gpuStatus).toBe('UNKNOWN');
  });

  it('records unknown GPU status when the status endpoint is unavailable', async () => {
    const result = await runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000,
      fetcher: async (url) => String(url).endsWith('/api/tags') ? tags()
        : String(url).endsWith('/api/ps') ? new Response('', { status: 503 })
          : Response.json({ model: 'mock', embeddings: [[1, 2], [1, 2], [1, 2]] }),
      lock: async () => ({ release: async () => {} }),
    });
    expect(result.gpuStatus).toBe('UNKNOWN');
  });

  it('accepts CPU use observed after the cold-start warmup', async () => {
    let checks = 0;
    const result = await runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000,
      fetcher: async (url) => String(url).endsWith('/api/tags') ? tags()
        : String(url).endsWith('/api/ps')
          ? Response.json({ models: checks++ === 0 ? [] : [{ name: 'mock', size: 100, size_vram: 0 }] })
          : Response.json({ model: 'mock', embeddings: [[1, 2], [1, 2], [1, 2]] }),
      lock: async () => ({ release: async () => {} }),
    });
    expect(checks).toBe(5);
    expect(result.gpuStatus).toBe('CPU_OBSERVED');
  });

  it('stops if GPU use appears after warmup', async () => {
    let checks = 0;
    let embeds = 0;
    await expect(runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000,
      fetcher: async (url) => {
        if (String(url).endsWith('/api/tags')) return tags();
        if (String(url).endsWith('/api/ps')) return Response.json({ models: [{ name: 'mock', size: 100, size_vram: checks++ === 0 ? 0 : 20 }] });
        embeds++;
        return Response.json({ model: 'mock', embeddings: [[1, 2], [1, 2], [1, 2]] });
      },
      lock: async () => ({ release: async () => {} }),
    })).rejects.toThrow('GPU observed');
    expect(embeds).toBe(1);
  });

  it('rejects oversized responses before parsing and never runs without the lock', async () => {
    const request = vi.fn(async () => new Response('x'.repeat(8 * 1024 * 1024 + 1)));
    const common = {
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000,
    };
    await expect(runCondition({ ...common, fetcher: request, lock: async () => ({ release: async () => {} }) }))
      .rejects.toThrow('exceeds limit');
    request.mockClear();
    await expect(runCondition({ ...common, fetcher: request, lock: async () => { throw new Error('locked'); } }))
      .rejects.toThrow('locked');
    expect(request).not.toHaveBeenCalled();
  });

  it('releases the lock without a request when aborted immediately after acquiring it', async () => {
    const controller = new AbortController();
    const fetcher = vi.fn();
    const release = vi.fn(async () => {});
    await expect(runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000, signal: controller.signal, fetcher,
      lock: async () => { controller.abort(); return { release }; },
    })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledOnce();
  });

  it('rejects nonfinite vector values', async () => {
    await expect(runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000,
      fetcher: async (url) => String(url).endsWith('/api/tags') ? tags() : String(url).endsWith('/api/ps')
        ? Response.json({ models: [{ name: 'mock', size: 100, size_vram: 0 }] })
        : new Response('{"model":"mock","embeddings":[[1e400,2],[1,2],[1,2]]}'),
      lock: async () => ({ release: async () => {} }),
    })).rejects.toThrow('Invalid embedding response');
  });

  it('rejects responses produced by a different model', async () => {
    await expect(runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000,
      fetcher: async (url) => String(url).endsWith('/api/tags') ? tags() : String(url).endsWith('/api/ps')
        ? Response.json({ models: [{ name: 'mock', size: 100, size_vram: 0 }] })
        : Response.json({ model: 'other', embeddings: [[1, 2], [1, 2], [1, 2]] }),
      lock: async () => ({ release: async () => {} }),
    })).rejects.toThrow('model mismatch');
  });

  it.each([
    ['HTTP error', () => new Response('no', { status: 503 })],
    ['invalid JSON', () => new Response('{')],
    ['vector count', () => Response.json({ model: 'mock', embeddings: [[1, 2]] })],
    ['wrong dimensions', () => Response.json({ model: 'mock', embeddings: [[1], [1], [1]] })],
  ])('rejects %s rather than treating it as a measurement', async (_name, response) => {
    await expect(runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 3, concurrency: 1, deadline: Date.now() + 5000,
      fetcher: async (url) => String(url).endsWith('/api/tags') ? tags() : String(url).endsWith('/api/ps')
        ? Response.json({ models: [{ name: 'mock', size: 100, size_vram: 0 }] })
        : response(),
      lock: async () => ({ release: async () => {} }),
    })).rejects.toThrow();
  });

  it('never exceeds the requested concurrent HTTP batches', async () => {
    let active = 0;
    let maximum = 0;
    await runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 1, concurrency: 2, deadline: Date.now() + 5000,
      fetcher: async (url, init) => {
        if (String(url).endsWith('/api/tags')) return tags();
        if (String(url).endsWith('/api/ps')) return Response.json({ models: [{ name: 'mock', size: 100, size_vram: 0 }] });
        active++;
        maximum = Math.max(maximum, active);
        await new Promise<void>((resolve) => setTimeout(resolve, 5));
        active--;
        const body = JSON.parse(String(init?.body)) as { input: string[] };
        return Response.json({ model: 'mock', embeddings: body.input.map(() => [1, 2]) });
      },
      lock: async () => ({ release: async () => {} }),
    });
    expect(maximum).toBe(2);
  });

  it('preserves the original error when aborting another concurrent worker', async () => {
    const fetcher: typeof fetch = async (url, init) => {
      if (String(url).endsWith('/api/tags')) return tags();
      if (String(url).endsWith('/api/ps')) return Response.json({ models: [{ name: 'mock', size: 100, size_vram: 0 }] });
      const body = JSON.parse(String(init?.body)) as { input: string[] };
      if (body.input[0] === 'one') {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
        });
      }
      return Response.json({ model: 'other', embeddings: [[1, 2]] });
    };

    await expect(runCondition({
      url: 'http://127.0.0.1:11434', model: 'mock', dimensions: 2, threads: 1,
      inputs, batchSize: 1, concurrency: 2, deadline: Date.now() + 5000,
      fetcher, lock: async () => ({ release: async () => {} }),
    })).rejects.toThrow('Ollama model mismatch');
  });
});
