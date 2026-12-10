// Real-process checks for `nexus serve-remote` (#389 residual risk: the integration suite runs the CLI in-process).
// Covers what in-process tests cannot: real process.exit codes, real signal delivery, real stdout/stderr redaction and
// the redacted indexer.log on disk. Embeddings come from a loopback Ollama stub; the built CLI is spawned.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { toolCall } from '../shared/mcp-request.js';
import {
  createRemoteFixture,
  httpCall,
  isListening,
  MARKERS,
  parseJsonRpc,
  remoteMcp,
  type RemoteFixture,
} from '../integration/remote/fixtures.js';

const isE2EEnabled = process.env.NEXUS_E2E === '1';
const isRoot = process.getuid?.() === 0;
const cliPath = join(process.cwd(), 'dist', 'bin', 'nexus.js');
const preload = join(process.cwd(), 'tests', 'fixtures', 'storage-ownership', 'remote-coordination-root-preload.mjs');
const DIMENSIONS = 16;

const vectorOf = (text: string): number[] => {
  const digest = createHash('sha256').update(text).digest();
  return Array.from({ length: DIMENSIONS }, (_, index) => ((digest[index] ?? 0) + 1) / 257);
};

const startOllamaStub = async (): Promise<{ readonly server: Server; readonly baseUrl: string }> => {
  const server = createServer((request, response) => {
    void (async () => {
      if (request.method === 'GET' && request.url === '/api/tags') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ models: [] }));
        return;
      }
      if (request.method === 'POST' && request.url === '/api/embed') {
        let body = '';
        for await (const chunk of request) body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
        const parsed = JSON.parse(body) as { input?: unknown };
        const input = Array.isArray(parsed.input) ? parsed.input.map(String) : [];
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ embeddings: input.map(vectorOf) }));
        return;
      }
      response.writeHead(404);
      response.end();
    })();
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Ollama stub did not bind');
  return { server, baseUrl: `http://127.0.0.1:${String(address.port)}` };
};

interface Spawned {
  readonly child: ChildProcessWithoutNullStreams;
  stdout: string;
  stderr: string;
}

describe.skipIf(!isE2EEnabled || isRoot)('nexus serve-remote E2E (real process)', () => {
  let fx: RemoteFixture | undefined;
  let ollama: Server | undefined;
  let home: string | undefined;
  let spawned: Spawned | undefined;

  afterEach(async () => {
    if (spawned !== undefined && spawned.child.exitCode === null && spawned.child.signalCode === null) {
      spawned.child.kill('SIGKILL');
      await once(spawned.child, 'exit');
    }
    spawned = undefined;
    await new Promise<void>((resolve) => {
      if (ollama === undefined) resolve();
      else ollama.close(() => resolve());
    });
    ollama = undefined;
    await fx?.cleanup();
    fx = undefined;
    if (home !== undefined) await rm(home, { recursive: true, force: true });
    home = undefined;
  });

  const prepare = async (): Promise<RemoteFixture> => {
    fx = await createRemoteFixture();
    const stub = await startOllamaStub();
    ollama = stub.server;
    await writeFile(join(fx.base, 'runtime.json'), JSON.stringify({
      embedding: { provider: 'ollama', baseUrl: stub.baseUrl, model: 'stub-embed', dimensions: DIMENSIONS },
    }));
    home = await realpath(await mkdtemp(join(tmpdir(), 'nexus-remote-e2e-home-')));
    await mkdir(join(home, 'coord'), { mode: 0o700 });
    return fx;
  };

  const spawnRemote = (configPath: string, extraEnv: Record<string, string> = {}): Spawned => {
    if (home === undefined) throw new Error('prepare() first');
    const child = spawn(process.execPath, ['--import', preload, cliPath, 'serve-remote', '--config', configPath], {
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        HOME: home,
        LANCEDB_LOG: 'off',
        NEXUS_TEST_COORDINATION_ROOT: join(home, 'coord'),
        ...extraEnv,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const result: Spawned = { child, stdout: '', stderr: '' };
    child.stdout.on('data', (chunk: Buffer) => { result.stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk: Buffer) => { result.stderr += chunk.toString('utf8'); });
    return result;
  };

  const exitCodeOf = async (child: ChildProcessWithoutNullStreams): Promise<number | null> => {
    if (child.exitCode !== null) return child.exitCode;
    const [code] = (await once(child, 'exit')) as [number | null];
    return code;
  };

  const waitFor = async (check: () => Promise<boolean> | boolean, what: string, timeoutMs = 60_000): Promise<void> => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      if (await check()) return;
      if (spawned !== undefined && spawned.child.exitCode !== null) {
        throw new Error(`serve-remote exited (${String(spawned.child.exitCode)}) while waiting for ${what}: ${spawned.stderr}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`timed out waiting for ${what}: ${spawned?.stderr ?? ''}`);
  };

  it('refuses a NEXUS_* variable with exit code 1 and never listens', async () => {
    const f = await prepare();
    spawned = spawnRemote(f.configPath, { NEXUS_STORAGE_ROOT_DIR: join(f.base, 'elsewhere') });
    expect(await exitCodeOf(spawned.child)).toBe(1);
    expect(spawned.stderr).toMatch(/serve-remote .* check failed/);
    expect(await isListening(f.port)).toBe(false);
  }, 60_000);

  it('refuses a symlinked token file with exit code 1', async () => {
    const f = await prepare();
    const link = join(f.base, 'secrets', 'tokens-link.json');
    await symlink(f.tokenFilePath, link);
    spawned = spawnRemote(await f.writeConfig({ tokenFile: link }, 'remote-symlink.json'));
    expect(await exitCodeOf(spawned.child)).toBe(1);
    expect(spawned.stderr).toMatch(/token file/i);
    expect(await isListening(f.port)).toBe(false);
  }, 60_000);

  it('serves over a real process, redacts real output and indexer.log, and exits 0 on SIGTERM', async () => {
    const f = await prepare();
    spawned = spawnRemote(f.configPath);
    await waitFor(() => spawned?.stdout.includes('nexus serve-remote listening on 127.0.0.1:') ?? false, 'listening line');
    await waitFor(async () => (await httpCall({ port: f.port, path: '/ready' })).status === 200, 'readiness');

    const response = await remoteMcp(f.port, f.tokens.a, toolCall('grep_search', { pattern: MARKERS.a }));
    expect(response.status).toBe(200);
    const structured = (parseJsonRpc(response.text)['result'] as { structuredContent?: Record<string, unknown> }).structuredContent;
    expect(structured?.['matches']).toEqual([expect.objectContaining({ filePath: 'src/a.ts' })]);
    expect((await remoteMcp(f.port, f.tokens.expired, toolCall('index_status', {}))).status).toBe(401);

    spawned.child.kill('SIGTERM');
    expect(await exitCodeOf(spawned.child)).toBe(0);
    expect(await isListening(f.port)).toBe(false);

    const runtimeDir = join(f.storageRoot, 'runtime');
    const logs = (await readdir(runtimeDir)).filter((name) => name.startsWith('indexer.log'));
    expect(logs.length).toBeGreaterThan(0);
    const texts = [spawned.stdout, spawned.stderr];
    for (const name of logs) texts.push(await readFile(join(runtimeDir, name), 'utf8'));
    expect(spawned.stderr).toContain('"audit"');
    for (const text of texts) {
      for (const literal of [f.tokens.a, f.tokens.b, f.tokens.expired, f.root, f.storageRoot, home ?? '']) {
        expect(text).not.toContain(literal);
      }
    }
    await expect(readdir(runtimeDir)).resolves.not.toContain('metrics.port');
  }, 120_000);
});
