import { EventEmitter } from 'node:events';
import { readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Writable } from 'node:stream';
import { format } from 'node:util';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { runServeCli } from '../../../src/bin/commands/serve.js';
import { runServeRemoteCli } from '../../../src/bin/commands/serve-remote.js';
import { MetricsHttpServer } from '../../../src/observability/metrics-server.js';
import { createRuntimeAssembly } from '../../../src/server/runtime-assembly.js';
import type { RuntimeAssembly } from '../../../src/server/runtime/assembly-types.js';
import { setWriterLeaseLostHandler } from '../../../src/server/runtime/writer-lease-loss.js';
import { remoteRuntimeDir } from '../../../src/server/remote/runtime-config.js';
import { REMOTE_TOOL_ALLOWLIST } from '../../../src/server/remote/types.js';
import { createSyntheticProvider, syntheticEmbeddingConfig } from '../../benchmarks/performance/synthetic-provider.js';
import { mcpPost, readJsonRpc, toolCall, toolsList } from '../../shared/mcp-request.js';
import {
  A_TS,
  createRemoteFixture,
  freePort,
  git,
  httpCall,
  isListening,
  MARKERS,
  parseJsonRpc,
  remoteMcp,
  type RemoteFixture,
} from './fixtures.js';

const isRoot = process.getuid?.() === 0;
const runtimeDir = (fx: RemoteFixture): string => remoteRuntimeDir(fx.storageRoot);
const HOME = process.env.HOME ?? '';

/** Captured output: models the real process, where stdout/stderr are patched by installRedactingStreams. */
class Capture extends Writable {
  text = '';
  redact: (text: string) => string = (text) => text;
  override _write(chunk: Buffer, _encoding: BufferEncoding, done: () => void): void {
    this.text += this.redact(chunk.toString('utf8'));
    done();
  }
}

interface RunningRemote {
  readonly exit: ReturnType<typeof vi.fn>;
  readonly output: Capture;
  readonly errorOutput: Capture;
  readonly assembly: () => RuntimeAssembly | undefined;
  stop(): Promise<void>;
}

const consoleCapture = new Capture();

const startRemote = async (fx: RemoteFixture, configPath = fx.configPath): Promise<RunningRemote> => {
  const exit = vi.fn();
  const signals = new EventEmitter();
  const output = new Capture();
  const errorOutput = new Capture();
  let assembly: RuntimeAssembly | undefined;
  await runServeRemoteCli(['--config', configPath], { PATH: process.env.PATH ?? '/usr/bin', HOME, LANCEDB_LOG: 'off' }, {
    output, errorOutput, exit, signalSource: signals, pollIntervalMs: 100, sourceSweepIntervalMs: 200,
    installRedactingStreams: (redact) => {
      output.redact = redact;
      errorOutput.redact = redact;
      consoleCapture.redact = redact;
      return { detach: () => undefined };
    },
    createRuntimeAssembly: async (config, deps) => {
      // Test-only: the internal synthetic factory demands its exact config; production checks already ran on `config`.
      assembly = await createRuntimeAssembly({ ...config, embedding: syntheticEmbeddingConfig }, { ...deps, createEmbeddingProvider: createSyntheticProvider });
      return assembly;
    },
  });
  return {
    exit, output, errorOutput, assembly: () => assembly,
    async stop() {
      if (exit.mock.calls.length > 0) return;
      signals.emit('SIGTERM');
      await vi.waitFor(() => {
        expect(exit).toHaveBeenCalled();
      }, { timeout: 30_000 });
      setWriterLeaseLostHandler(undefined);
    },
  };
};

const ready = (port: number) => httpCall({ port, path: '/ready' });
const waitReady = async (port: number, remote?: RunningRemote): Promise<void> => {
  if (remote !== undefined && remote.exit.mock.calls.length > 0) {
    throw new Error(`remote exited during startup: ${remote.errorOutput.text}`);
  }
  await vi.waitFor(async () => {
    expect((await ready(port)).status).toBe(200);
  }, { timeout: 60_000, interval: 100 });
};

const call = async (fx: RemoteFixture, token: string, name: string, args: Record<string, unknown>) => {
  const response = await remoteMcp(fx.port, token, toolCall(name, args));
  return { response, body: response.status === 200 ? parseJsonRpc(response.text) : {} };
};
const structured = (body: Record<string, unknown>): Record<string, unknown> =>
  (body['result'] as { structuredContent?: Record<string, unknown> } | undefined)?.structuredContent ?? {};
const listTools = async (fx: RemoteFixture, token: string): Promise<string[]> => {
  const response = await remoteMcp(fx.port, token, toolsList());
  return ((parseJsonRpc(response.text)['result'] as { tools: Array<{ name: string }> }).tools).map((tool) => tool.name);
};

beforeEach(() => {
  for (const method of ['error', 'warn', 'log', 'info'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      consoleCapture.write(`${format(...args)}\n`);
    });
  }
});

describe.skipIf(isRoot).sequential('remote pilot (#389)', () => {
  describe.sequential('one running remote', () => {
    let fx: RemoteFixture;
    let remote: RunningRemote;
    const seen: string[] = [];
    const metricsStart = vi.spyOn(MetricsHttpServer.prototype, 'start');

    beforeAll(async () => {
      fx = await createRemoteFixture();
      remote = await startRemote(fx);
      expect(remote.exit).not.toHaveBeenCalled();
      await waitReady(fx.port, remote);
    }, 120_000);
    afterAll(async () => {
      await remote.stop();
      await fx.cleanup();
    }, 60_000);

    const tracked = async (token: string, name: string, args: Record<string, unknown>) => {
      const result = await call(fx, token, name, args);
      seen.push(result.response.text);
      return result;
    };

    it('normal use: token a lists exactly the 8 tools and read tools succeed with relative paths', async () => {
      expect((await listTools(fx, fx.tokens.a)).sort()).toEqual([...REMOTE_TOOL_ALLOWLIST].sort());

      const grep = structured((await tracked(fx.tokens.a, 'grep_search', { pattern: MARKERS.a })).body);
      expect(grep['matches']).toEqual([expect.objectContaining({ filePath: 'src/a.ts', lineNumber: 2 })]);

      const hybrid = await tracked(fx.tokens.a, 'hybrid_search', { query: 'remote pilot alpha', includeSnippet: true, grepPattern: MARKERS.a });
      expect(structured(hybrid.body)['error']).toBeUndefined();
      for (const item of structured(hybrid.body)['results'] as Array<{ chunk: { filePath: string } }>) {
        expect(path.isAbsolute(item.chunk.filePath)).toBe(false);
      }

      const context = structured((await tracked(fx.tokens.a, 'get_context', { filePath: 'src/a.ts' })).body);
      expect(context['content']).toContain(MARKERS.a);

      const outline = structured((await tracked(fx.tokens.a, 'get_file_outline', { filePath: 'src/a.ts' })).body);
      const symbolId = (outline['symbols'] as Array<{ symbolId: string }> | undefined)?.[0]?.symbolId;
      expect(symbolId).toMatch(/^symbol_v1_/);
      const source = structured((await tracked(fx.tokens.a, 'get_symbol_source', { symbolId })).body);
      expect(source['source']).toContain(MARKERS.a);

      const status = structured((await tracked(fx.tokens.a, 'index_status', {})).body);
      expect(Object.keys(status)).toEqual(expect.arrayContaining(['indexStats', 'vectorStats', 'pipelineProgress']));
      expect(JSON.stringify(status)).not.toMatch(/currentFile|lastError"|pluginHealth/);
    });

    it('token b sees only grep_search; hybrid_search with token b → unknown-tool error', async () => {
      expect(await listTools(fx, fx.tokens.b)).toEqual(['grep_search']);
      const { body } = await tracked(fx.tokens.b, 'hybrid_search', { query: 'x' });
      const result = body['result'] as { isError?: boolean } | undefined;
      expect(body['error'] !== undefined || result?.isError === true).toBe(true);
      expect(JSON.stringify(body)).not.toContain(MARKERS.a);
    });

    it('reindex and LSP tools are absent for every token', async () => {
      for (const token of [fx.tokens.a, fx.tokens.b]) {
        const tools = await listTools(fx, token);
        for (const name of ['reindex', 'get_definition', 'get_references', 'get_implementations']) expect(tools).not.toContain(name);
        const { body } = await tracked(token, 'reindex', { fullRebuild: true });
        const result = body['result'] as { isError?: boolean } | undefined;
        expect(body['error'] !== undefined || result?.isError === true).toBe(true);
      }
    });

    it('denials: ineligible paths are REMOTE_NOT_FOUND and other repositories are never found', async () => {
      for (const filePath of ['.env.example', 'link.ts', 'secret.log', '.git/config', '../x', path.join(fx.siblingWorktree, 'src/sibling.ts')]) {
        expect(structured((await tracked(fx.tokens.a, 'get_context', { filePath })).body)['code']).toBe('REMOTE_NOT_FOUND');
      }
      for (const marker of [MARKERS.sibling, MARKERS.unrelated, MARKERS.secretLog, MARKERS.envExample]) {
        const grep = structured((await tracked(fx.tokens.a, 'grep_search', { pattern: marker })).body);
        expect(grep['matches']).toEqual([]);
        const semantic = await tracked(fx.tokens.a, 'semantic_search', { query: marker, topK: 50 });
        expect(semantic.response.text).not.toContain(marker);
      }
      for (const text of seen) {
        for (const literal of [fx.siblingWorktree, fx.unrelatedRepo, fx.root, fx.storageRoot]) expect(text).not.toContain(literal);
      }
    });

    it('auth: expired → 401; unknown workspace ids give identical 404 responses', async () => {
      expect((await remoteMcp(fx.port, fx.tokens.expired, toolsList())).status).toBe(401);
      expect((await remoteMcp(fx.port, undefined, toolsList())).status).toBe(401);
      const unknownA = await remoteMcp(fx.port, fx.tokens.a, toolsList(), 'nothere');
      const unknownB = await remoteMcp(fx.port, fx.tokens.b, toolsList(), 'other-ws');
      expect(unknownA.status).toBe(404);
      expect(unknownB.status).toBe(404);
      expect(unknownB.text).toBe(unknownA.text);
    });

    it('writer ownership: a local nexus serve on the remote storage fails closed; remote stays ready', async () => {
      const exit = vi.fn();
      const errorOutput = new Capture();
      await runServeCli(['--project-root', fx.root, '--port', String(await freePort())], {
        NEXUS_STORAGE_ROOT_DIR: runtimeDir(fx),
        NEXUS_STORAGE_METADATA_DB_PATH: path.join(runtimeDir(fx), 'metadata.db'),
        NEXUS_STORAGE_VECTOR_DB_PATH: path.join(runtimeDir(fx), 'vectors'),
      }, {
        output: new Capture(), errorOutput, exit, signalSource: new EventEmitter(),
        createRuntime: async (config) => (await createRuntimeAssembly({ ...config, embedding: syntheticEmbeddingConfig }, { createEmbeddingProvider: createSyntheticProvider })).runtime,
      });
      setWriterLeaseLostHandler(undefined);
      expect(exit).toHaveBeenCalledWith(1);
      expect((await ready(fx.port)).status).toBe(200);
    });

    it('metrics: no metrics server and no metrics port file', async () => {
      expect(metricsStart).not.toHaveBeenCalled();
      await expect(stat(path.join(runtimeDir(fx), 'metrics.port'))).rejects.toThrow();
    });

    it('logs: captured output and every indexer.log* contain no token, root, storageRoot or HOME', async () => {
      await remote.stop();
      const logs = (await readdir(runtimeDir(fx))).filter((name) => name.startsWith('indexer.log'));
      expect(logs.length).toBeGreaterThan(0);
      const texts = [remote.output.text, remote.errorOutput.text, consoleCapture.text];
      for (const name of logs) texts.push(await readFile(path.join(runtimeDir(fx), name), 'utf8'));
      expect(remote.errorOutput.text).toContain('"audit"');
      for (const text of texts) {
        for (const literal of [fx.tokens.a, fx.tokens.b, fx.tokens.expired, fx.root, fx.storageRoot, HOME]) {
          expect(text).not.toContain(literal);
        }
      }
    });
  });

  it('symlinked token file: startup exits 1 and the port is not listening', async () => {
    const fx = await createRemoteFixture();
    try {
      const link = path.join(fx.base, 'secrets', 'tokens-link.json');
      await symlink(fx.tokenFilePath, link);
      const remote = await startRemote(fx, await fx.writeConfig({ tokenFile: link }, 'remote-symlink.json'));
      expect(remote.exit).toHaveBeenCalledWith(1);
      expect(remote.errorOutput.text).toMatch(/token file/);
      expect(await isListening(fx.port)).toBe(false);
    } finally {
      await fx.cleanup();
    }
  }, 120_000);

  it('rotation: tokens change only on restart', async () => {
    const fx = await createRemoteFixture();
    let remote: Awaited<ReturnType<typeof startRemote>> | undefined;
    try {
      const c = (await import('../../../src/server/remote/auth.js')).generateRemoteToken().token;
      remote = await startRemote(fx);
      await waitReady(fx.port, remote);
      await remote.stop();
      remote = undefined;
      await fx.writeTokens([{ id: 'a', token: fx.tokens.a }, { id: 'c', token: c }]);
      remote = await startRemote(fx);
      await waitReady(fx.port, remote);
      expect((await remoteMcp(fx.port, fx.tokens.a, toolsList())).status).toBe(200);
      expect((await remoteMcp(fx.port, c, toolsList())).status).toBe(200);
      await remote.stop();
      remote = undefined;
      await fx.writeTokens([{ id: 'c', token: c }]);
      remote = await startRemote(fx);
      await waitReady(fx.port, remote);
      expect((await remoteMcp(fx.port, fx.tokens.a, toolsList())).status).toBe(401);
      expect((await remoteMcp(fx.port, c, toolsList())).status).toBe(200);
    } finally {
      try {
        await remote?.stop();
      } finally {
        await fx.cleanup();
      }
    }
  }, 240_000);

  it('committed boundary: a source change refuses serving; HEAD ≠ approvedCommit or a missing approved file refuses startup', async () => {
    const fx = await createRemoteFixture();
    try {
      const remote = await startRemote(fx);
      await waitReady(fx.port, remote);
      await fx.makeWritable();
      await writeFile(path.join(fx.root, 'src', 'a.ts'), A_TS.replace(MARKERS.a, 'CHANGED_AFTER_APPROVAL'));
      await vi.waitFor(async () => {
        const response = await ready(fx.port);
        expect(response.status).toBe(503);
        const readiness = JSON.parse(response.text) as { status: string; reason: string };
        expect(readiness.status).toBe('not_ready');
        expect(['SOURCE_CHANGED', 'SOURCE_MISMATCH']).toContain(readiness.reason);
      }, { timeout: 30_000, interval: 100 });
      expect((await remoteMcp(fx.port, fx.tokens.a, toolCall('get_context', { filePath: 'src/a.ts' }))).status).toBe(503);
      await remote.stop();

      git(fx.root, 'commit', '-q', '-am', 'unapproved change');
      await fx.makeReadOnly();
      const headMismatch = await startRemote(fx);
      expect(headMismatch.exit).toHaveBeenCalledWith(1);
      expect(headMismatch.errorOutput.text).toMatch(/HEAD_MISMATCH/);

      await fx.makeWritable();
      git(fx.root, 'reset', '-q', '--hard', fx.approvedCommit);
      await rm(path.join(fx.root, 'src', 'b.ts'));
      await fx.makeReadOnly();
      const missing = await startRemote(fx);
      expect(missing.exit).toHaveBeenCalledWith(1);
      expect(await isListening(fx.port)).toBe(false);
    } finally {
      await fx.cleanup();
    }
  }, 240_000);

  it('index/content inconsistency prevents disclosure and latches INDEX_MISMATCH', async () => {
    const fx = await createRemoteFixture();
    let remote: Awaited<ReturnType<typeof startRemote>> | undefined;
    try {
      remote = await startRemote(fx);
      await waitReady(fx.port, remote);
      const assembly = remote.assembly();
      if (assembly === undefined) throw new Error('assembly not captured');
      const query = 'stale index probe';
      const [embedding] = await createSyntheticProvider().embed([query]);
      await assembly.diagnostics.vectorStore.deleteByFilePath('src/a.ts');
      await assembly.diagnostics.vectorStore.upsertChunks([{
        id: 'stale-chunk', filePath: 'src/a.ts', content: 'NON_APPROVED_STALE_TEXT', language: 'typescript',
        symbolKind: 'function', startLine: 1, endLine: 3, hash: 'stale',
      }], [embedding ?? []]);
      const response = await remoteMcp(fx.port, fx.tokens.a, toolCall('semantic_search', { query, topK: 50 }));
      expect(response.text).not.toContain('NON_APPROVED_STALE_TEXT');
      await vi.waitFor(async () => {
        expect(JSON.parse((await ready(fx.port)).text)).toEqual({ status: 'not_ready', reason: 'INDEX_MISMATCH' });
      }, { timeout: 10_000 });
    } finally {
      try {
        await remote?.stop();
      } finally {
        await fx.cleanup();
      }
    }
  }, 180_000);

  it('cleanup: SIGTERM closes the port and a restart on the same storage becomes ready', async () => {
    const fx = await createRemoteFixture();
    let remote: Awaited<ReturnType<typeof startRemote>> | undefined;
    try {
      remote = await startRemote(fx);
      await waitReady(fx.port, remote);
      const firstRemote = remote;
      await firstRemote.stop();
      expect(firstRemote.exit).toHaveBeenCalledWith(0);
      expect(await isListening(fx.port)).toBe(false);
      remote = undefined;
      remote = await startRemote(fx);
      await waitReady(fx.port, remote);
    } finally {
      try {
        await remote?.stop();
      } finally {
        await fx.cleanup();
      }
    }
  }, 180_000);

  it('local compatibility: a local HTTP v2 server still rejects non-loopback Host and exposes all 12 tools with NEXUS_* codes', async () => {
    const fx = await createRemoteFixture();
    const exit = vi.fn();
    const signals = new EventEmitter();
    const output = new Capture();
    try {
      const port = await freePort();
      const storage = path.join(fx.base, 'sibling-storage');
      await runServeCli(['--project-root', fx.siblingWorktree, '--port', String(port)], {
        NEXUS_STORAGE_ROOT_DIR: storage,
        NEXUS_STORAGE_METADATA_DB_PATH: path.join(storage, 'metadata.db'),
        NEXUS_STORAGE_VECTOR_DB_PATH: path.join(storage, 'vectors'),
      }, {
        output, errorOutput: new Capture(), exit, signalSource: signals,
        createRuntime: async (config) => (await createRuntimeAssembly({ ...config, embedding: syntheticEmbeddingConfig }, { createEmbeddingProvider: createSyntheticProvider })).runtime,
      });
      expect(exit).not.toHaveBeenCalled();
      const url = `http://127.0.0.1:${String(port)}/mcp`;
      const evil = await httpCall({ port, method: 'POST', path: '/mcp', headers: { host: 'evil.example', 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}' });
      expect(evil.status).toBe(403);
      const list = await readJsonRpc(await fetch(mcpPost(url, toolsList())));
      expect((list['result'] as { tools: unknown[] }).tools).toHaveLength(12);
      const missing = await readJsonRpc(await fetch(mcpPost(url, toolCall('get_context', { filePath: 'does-not-exist.ts' }))));
      expect(String(structured(missing)['code'])).toMatch(/^NEXUS_/);
    } finally {
      signals.emit('SIGTERM');
      await vi.waitFor(() => {
        expect(exit).toHaveBeenCalled();
      }, { timeout: 30_000 });
      setWriterLeaseLostHandler(undefined);
      await fx.cleanup();
    }
  }, 180_000);
});
