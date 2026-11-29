import { createServer } from 'node:http';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../src/config/index.js';
import { runAutotune } from '../../src/autotune/command.js';
import { runCondition } from '../../src/autotune/benchmark.js';

describe('autotune integration', () => {
  it('loads the project root using CLI, environment, then working-directory precedence', async () => {
    const root = await mkdtemp(join(tmpdir(), 'nexus-autotune-roots-'));
    const paths = ['cwd', 'env', 'explicit'].map((name) => join(root, name));
    const oldRoot = process.env.NEXUS_PROJECT_ROOT;
    const oldModel = process.env.NEXUS_EMBEDDING_MODEL;
    const oldDimensions = process.env.NEXUS_EMBEDDING_DIMENSIONS;
    try {
      delete process.env.NEXUS_EMBEDDING_MODEL;
      delete process.env.NEXUS_EMBEDDING_DIMENSIONS;
      for (const [index, path] of paths.entries()) {
        await mkdir(path, { recursive: true });
        await writeFile(join(path, '.nexus.json'), JSON.stringify({ embedding: { model: `model-${index}`, dimensions: 100 + index } }));
      }
      vi.spyOn(process, 'cwd').mockReturnValue(paths[0] as string);
      delete process.env.NEXUS_PROJECT_ROOT;
      expect((await runAutotune([])).current_config.model).toBe('model-0');
      process.env.NEXUS_PROJECT_ROOT = paths[1];
      expect((await runAutotune([])).current_config.model).toBe('model-1');
      const result = await runAutotune(['--project-root', relative(paths[0] as string, paths[2] as string)]);
      expect(result.current_config).toMatchObject({ model: 'model-2', dimensions: 102 });
    } finally {
      vi.restoreAllMocks();
      if (oldRoot === undefined) delete process.env.NEXUS_PROJECT_ROOT; else process.env.NEXUS_PROJECT_ROOT = oldRoot;
      if (oldModel === undefined) delete process.env.NEXUS_EMBEDDING_MODEL; else process.env.NEXUS_EMBEDDING_MODEL = oldModel;
      if (oldDimensions === undefined) delete process.env.NEXUS_EMBEDDING_DIMENSIONS; else process.env.NEXUS_EMBEDDING_DIMENSIONS = oldDimensions;
      await rm(root, { recursive: true, force: true });
    }
  });

  it('measures a mock Ollama service without modifying the project or starting a runtime', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'nexus-autotune-test-'));
    const proxyKeys = ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy', 'NO_PROXY', 'no_proxy'];
    const oldProxy = new Map(proxyKeys.map((key) => [key, process.env[key]]));
    let proxyRequests = 0;
    let unsafeHeaders = false;
    let unsafeInput = false;
    const proxy = createServer((_request, response) => { proxyRequests++; response.writeHead(502).end(); });
    const server = createServer((request, response) => {
      if (request.headers.authorization !== undefined || request.headers['x-api-key'] !== undefined) unsafeHeaders = true;
      response.setHeader('content-type', 'application/json');
      if (request.url === '/api/tags') {
        response.end(JSON.stringify({ models: [{ name: 'mock:latest', size: 100 }] }));
        return;
      }
      if (request.url === '/api/ps') {
        response.end(JSON.stringify({ models: [{ name: 'mock:latest', size: 100, size_vram: 0 }] }));
        return;
      }
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString()) as { model: string; input: string[]; truncate: boolean };
        if (body.input.some((text) => !text.startsWith('// Synthetic deterministic benchmark '))) unsafeInput = true;
        if (body.truncate !== false) { response.statusCode = 400; response.end('{}'); return; }
        setTimeout(() => response.end(JSON.stringify({ model: body.model, embeddings: body.input.map(() => [1, 2]) })), 30);
      });
    });
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
      const proxyAddress = proxy.address();
      if (proxyAddress === null || typeof proxyAddress === 'string') throw new Error('missing proxy address');
      process.env.HTTP_PROXY = `http://127.0.0.1:${proxyAddress.port}`;
      process.env.http_proxy = process.env.HTTP_PROXY;
      process.env.HTTPS_PROXY = process.env.HTTP_PROXY;
      process.env.https_proxy = process.env.HTTP_PROXY;
      process.env.ALL_PROXY = process.env.HTTP_PROXY;
      process.env.all_proxy = process.env.HTTP_PROXY;
      process.env.NO_PROXY = '';
      process.env.no_proxy = '';
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('missing address');
      const config = await loadConfig({ projectRoot: dir, env: {
        NEXUS_EMBEDDING_PROVIDER: 'ollama', NEXUS_EMBEDDING_MODEL: 'mock',
        NEXUS_EMBEDDING_DIMENSIONS: '2', NEXUS_EMBEDDING_BASE_URL: `http://127.0.0.1:${address.port}`,
        NEXUS_OLLAMA_NUM_THREAD: '1',
      } });
      const before = await readdir(dir);
      const result = await runAutotune(['--trust-local-ollama', '--profile', 'fast'], {
        load: async () => config, localService: async () => true,
        hardware: async () => ({
          os: 'test', architecture: 'x64', cpuModel: undefined, physicalCpus: 'UNKNOWN',
          totalMemoryBytes: 10000, availableMemoryBytes: 5000, client: { logicalCpus: 1 }, ollama: 'UNKNOWN',
          pressure: { cpuSomeAvg10: null, memorySomeAvg10: null, ioSomeAvg10: null },
        }),
        benchmark: async (options) => runCondition({ ...options, lock: async () => ({ release: async () => {} }) }),
      });
      expect(result.benchmark_results).toHaveLength(1);
      expect(result.result).toBe('KEEP_CURRENT');
      expect(result.recommendation).toMatchObject({ threads: 1 });
      expect(await readdir(dir)).toEqual(before);
      expect(proxyRequests).toBe(0);
      expect(unsafeHeaders).toBe(false);
      expect(unsafeInput).toBe(false);
    } finally {
      for (const [key, value] of oldProxy) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      await new Promise<void>((resolve, reject) => proxy.close((error) => error ? reject(error) : resolve()));
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('rejects redirects without contacting the redirect destination', async () => {
    let followed = 0;
    const destination = createServer((_request, response) => { followed++; response.end('{}'); });
    await new Promise<void>((resolve) => destination.listen(0, '127.0.0.1', resolve));
    const dest = destination.address();
    if (dest === null || typeof dest === 'string') throw new Error('missing address');
    const server = createServer((_request, response) => {
      response.writeHead(302, { location: `http://127.0.0.1:${dest.port}/api/tags` }).end();
    });
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('missing address');
      await expect(runCondition({
        url: `http://127.0.0.1:${address.port}`, model: 'mock', dimensions: 2,
        threads: 1, inputs: ['synthetic'], batchSize: 1, concurrency: 1,
        deadline: Date.now() + 3000, lock: async () => ({ release: async () => {} }),
      })).rejects.toThrow('redirect');
      expect(followed).toBe(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await new Promise<void>((resolve) => destination.close(() => resolve()));
    }
  });
});
