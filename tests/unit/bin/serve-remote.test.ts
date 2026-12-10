import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Writable } from 'node:stream';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { runServeRemoteCli, type ServeRemoteCliDependencies } from '../../../src/bin/commands/serve-remote.js';
import { computeBytesHash } from '../../../src/indexer/hash.js';
import { RemoteConfigError, type RemoteConfig } from '../../../src/server/remote/config.js';
import { ClonePreconditionError } from '../../../src/server/remote/git.js';
import type { RemoteListenerDeps } from '../../../src/server/remote/listener.js';
import type { SourceBoundary } from '../../../src/server/remote/source-boundary.js';
import { TokenFileError, type TokenEntry } from '../../../src/server/remote/token-file.js';
import { DEFAULT_REMOTE_LIMITS, REMOTE_TOOL_ALLOWLIST, type RemoteToolName } from '../../../src/server/remote/types.js';
import type { RuntimeAssemblyDependencies } from '../../../src/server/runtime/assembly-types.js';
import { TOOL_DEFINITIONS, type ToolName } from '../../../src/server/tools/registry/definitions.js';
import { toolResult } from '../../../src/server/tools/tool-support.js';
import type { ToolHandler } from '../../../src/server/tools/types.js';
import type { Config } from '../../../src/types/index.js';

const ROOT = '/srv/remote/clone';
const STORAGE = '/srv/remote/storage';
const SOURCE = Buffer.from('export const a = 1;\n');

const remoteConfig: RemoteConfig = {
  schemaVersion: 1,
  workspace: { id: 'markview', root: ROOT, approvedCommit: 'a'.repeat(40), contentScope: 'committed' },
  runtimeConfigPath: '/srv/remote/runtime.json',
  storageRoot: STORAGE,
  listen: { port: 9300 },
  externalHost: 'node.example.ts.net',
  allowedOrigins: [],
  tokenFile: '/srv/remote/secrets/tokens.json',
  limits: DEFAULT_REMOTE_LIMITS,
  forbiddenPathProbes: ['/home/dev'],
};

const tokenEntry = (id: string, tools: readonly RemoteToolName[]): TokenEntry => ({
  id,
  sha256: createHash('sha256').update(id).digest(),
  principal: { id, workspaces: new Set(['markview']), tools: new Set(tools) },
});

const baseConfig = (): Config => ({
  projectRoot: ROOT,
  storage: { rootDir: `${ROOT}/.nexus`, metadataDbPath: `${ROOT}/.nexus/metadata.db`, vectorDbPath: `${ROOT}/.nexus/vectors` },
  watcher: { debounceMs: 100, maxQueueSize: 10, fullScanThreshold: 10, ignorePaths: ['.git', '.env'] },
  embedding: { provider: 'test', dimensions: 8 },
  http: { host: '127.0.0.1', maxTopK: 100, maxResultsLimit: 1000 },
  packageMode: false,
  lsp: { enabled: true, typescript: { executable: null, args: [] }, startupTimeoutMs: 1000 },
}) as unknown as Config;

const sink = (): Writable & { text: () => string } => {
  const chunks: string[] = [];
  const stream = new Writable({ write(chunk: Buffer, _encoding, done) { chunks.push(chunk.toString()); done(); } }) as Writable & { text: () => string };
  stream.text = () => chunks.join('');
  return stream;
};

interface Harness {
  readonly deps: ServeRemoteCliDependencies;
  readonly exit: ReturnType<typeof vi.fn>;
  readonly errorOutput: ReturnType<typeof sink>;
  readonly output: ReturnType<typeof sink>;
  readonly signals: EventEmitter;
  readonly listenerDeps: () => RemoteListenerDeps;
  readonly assemblyDeps: () => RuntimeAssemblyDependencies;
  readonly closed: string[];
  readonly status: { indexed: boolean; hash: string };
}

const harness = async (overrides: Partial<ServeRemoteCliDependencies> = {}): Promise<Harness> => {
  const exit = vi.fn();
  const errorOutput = sink();
  const output = sink();
  const signals = new EventEmitter();
  const closed: string[] = [];
  const status = { indexed: false, hash: await computeBytesHash(SOURCE) };
  let capturedListener: RemoteListenerDeps | undefined;
  let capturedAssembly: RuntimeAssemblyDependencies | undefined;
  const boundary = {
    verifyAll: () => Promise.resolve('ok'),
    verifiedBytes: (p: string) => Promise.resolve(p === 'src/a.ts' ? SOURCE : null),
    normalize: (p: string) => (p === 'src/a.ts' ? p : null),
    verify: () => Promise.resolve('ok'),
    verifiedLines: () => Promise.resolve(['export const a = 1;', '']),
    approvedPaths: new Set(['src/a.ts']),
  } as unknown as SourceBoundary;
  const indexStatus: ToolHandler = () => Promise.resolve(toolResult({
    indexStats: { lastIndexedAt: status.indexed ? '2026-12-10T00:00:00.000Z' : null, lastError: null },
    pipelineProgress: { status: 'idle' },
  }));
  const baseHandlers = Object.fromEntries(TOOL_DEFINITIONS.map((d) => [d.name, d.name === 'index_status' ? indexStatus : () => Promise.resolve(toolResult({}))])) as Record<ToolName, ToolHandler>;
  const deps: ServeRemoteCliDependencies = {
    output, errorOutput, exit, signalSource: signals, uid: 1000, pollIntervalMs: 5,
    loadRemoteConfig: () => Promise.resolve(remoteConfig),
    installRedactingStreams: () => ({ detach: () => undefined }),
    assertProcessIsolation: () => Promise.resolve(),
    verifyClonePreconditions: () => Promise.resolve(),
    loadApprovedTree: () => Promise.resolve(new Map([['src/a.ts', 'b'.repeat(40)]])),
    listIgnoredEntries: () => Promise.resolve(['secret.log']),
    createSourceBoundary: () => Promise.resolve(boundary),
    loadTokenFile: () => Promise.resolve([tokenEntry('a', [...REMOTE_TOOL_ALLOWLIST]), tokenEntry('b', ['grep_search'])]),
    loadConfig: vi.fn(() => Promise.resolve(baseConfig())),
    assertRemoteEffectiveConfig: () => Promise.resolve(),
    ensureStorageBinding: () => Promise.resolve(),
    createRuntimeAssembly: vi.fn((_config: Config, assemblyDeps?: RuntimeAssemblyDependencies) => {
      capturedAssembly = assemblyDeps;
      return Promise.resolve({
        runtime: { initialize: () => Promise.resolve(), createServer: () => ({}), close: () => { closed.push('runtime'); return Promise.resolve(); } },
        options: {},
        diagnostics: {
          metadataStore: {
            getAllFileNodes: () => Promise.resolve([{ path: 'src', hash: 'd', parentPath: null, isDirectory: true }, { path: 'src/a.ts', hash: status.hash, parentPath: 'src', isDirectory: false }]),
            getFullRebuildRecovery: () => Promise.resolve(null),
          },
          queueSnapshot: () => ({ size: 0, postScanSize: 0, dropped: 0, state: 'normal', postScanActive: false }),
          pendingDrainCount: () => 0,
        },
      } as never);
    }),
    createToolBridge: () => Promise.resolve({ handlers: baseHandlers, close: () => { closed.push('bridge'); return Promise.resolve(); } }),
    startListener: vi.fn((listenerDeps: RemoteListenerDeps) => {
      capturedListener = listenerDeps;
      return Promise.resolve({ port: () => 9300, close: () => { closed.push('listener'); return Promise.resolve(); } });
    }),
    ...overrides,
  };
  return {
    deps, exit, errorOutput, output, signals, closed, status,
    listenerDeps: () => {
      if (capturedListener === undefined) throw new Error('listener not started');
      return capturedListener;
    },
    assemblyDeps: () => capturedAssembly ?? {},
  };
};

const start = async (h: Harness, argv = ['--config', '/srv/remote/remote.json']) => {
  await runServeRemoteCli(argv, { PATH: '/usr/bin', HOME: '/home/svc', LANCEDB_LOG: 'off' }, h.deps);
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('runServeRemoteCli', () => {
  it('exits 1 without --config', async () => {
    const h = await harness();
    await start(h, []);
    expect(h.exit).toHaveBeenCalledWith(1);
    expect(h.deps.startListener).not.toHaveBeenCalled();
  });

  it('--generate-token prints a valid token and its sha256 and exits 0', async () => {
    const h = await harness();
    await start(h, ['--generate-token']);
    const text = h.output.text();
    const token = /nxr_[A-Za-z0-9_-]{43}/.exec(text)?.[0];
    expect(token).toBeDefined();
    expect(text).toContain(createHash('sha256').update(token ?? '').digest('hex'));
    expect(h.exit).toHaveBeenCalledWith(0);
  });

  const failures: Array<[string, Partial<ServeRemoteCliDependencies>, RegExp]> = [
    ['config invalid', { loadRemoteConfig: () => Promise.reject(new RemoteConfigError('Unknown remote config key: x')) }, /remote config/i],
    ['isolation fails (NEXUS_* or writable clone)', { assertProcessIsolation: () => Promise.reject(new RemoteConfigError('serve-remote refuses to start with NEXUS_* environment variables set')) }, /isolation/i],
    ['clone precondition fails', { verifyClonePreconditions: () => Promise.reject(new ClonePreconditionError('HEAD_MISMATCH')) }, /HEAD_MISMATCH/],
    ['verifyAll mismatch', { createSourceBoundary: () => Promise.resolve({ verifyAll: () => Promise.resolve('mismatch') } as unknown as SourceBoundary) }, /approved source/i],
    ['token file invalid', { loadTokenFile: () => Promise.reject(new TokenFileError('Token file must be a regular file, not a symlink')) }, /token file/i],
    ['loadConfig rejects external provider', { loadConfig: () => Promise.reject(new Error('Local HTTP v2 is local-only')) }, /runtime config/i],
    ['storage bound to another commit', { ensureStorageBinding: () => Promise.reject(new RemoteConfigError('Storage was built for another approved commit; clear it manually')) }, /storage/i],
    ['initialize rejects (watcher fatal)', {
      createRuntimeAssembly: () => Promise.resolve({ runtime: { initialize: () => Promise.reject(Object.assign(new Error('EMFILE'), { code: 'EMFILE' })), close: () => Promise.resolve() } } as never),
    }, /runtime/i],
  ];
  for (const [name, override, pattern] of failures) {
    it(`exits 1 and never starts the listener when ${name}`, async () => {
      const h = await harness(override);
      await start(h);
      expect(h.exit).toHaveBeenCalledWith(1);
      expect(h.deps.startListener).not.toHaveBeenCalled();
      expect(h.errorOutput.text()).toMatch(pattern);
    });
  }

  it('passes loadConfig env {} and configFilePath', async () => {
    const h = await harness();
    await start(h);
    expect(h.deps.loadConfig).toHaveBeenCalledWith({ projectRoot: ROOT, configFilePath: '/srv/remote/runtime.json', env: {}, transportMode: 'v2-http' });
  });

  it('passes remote runtime options and forced overrides to createRuntimeAssembly', async () => {
    const h = await harness();
    await start(h);
    const [config] = vi.mocked(h.deps.createRuntimeAssembly as (c: Config, d?: RuntimeAssemblyDependencies) => Promise<unknown>).mock.calls[0] ?? [];
    expect(config?.storage.rootDir).toBe(`${STORAGE}/runtime`);
    expect(config?.storage.metadataDbPath).toBe(`${STORAGE}/runtime/metadata.db`);
    expect(config?.storage.vectorDbPath).toBe(`${STORAGE}/runtime/vectors`);
    expect(config?.lsp.enabled).toBe(false);
    expect(config?.watcher.ignorePaths).toContain('secret.log');
    expect(config?.http?.maxTopK).toBe(DEFAULT_REMOTE_LIMITS.maxTopK);
    const assemblyDeps = h.assemblyDeps();
    expect(assemblyDeps.metricsHttp).toBe('disabled');
    expect(assemblyDeps.watcherStartFailure).toBe('fatal');
    expect(typeof assemblyDeps.logRedactor).toBe('function');
    expect(assemblyDeps.logRedactor?.(`at ${ROOT}/a and ${STORAGE}/b and /home/svc/c`)).toBe('at <workspace>/a and <storage>/b and <home>/c');
    expect(typeof assemblyDeps.onSourceEvent).toBe('function');
  });

  it('registers each principal\'s tool set only', async () => {
    const h = await harness();
    await start(h);
    const listener = h.listenerDeps();
    const list = async (id: string) => {
      const principal = { id, workspaces: new Set(['markview']), tools: new Set<RemoteToolName>() };
      const response = await listener.handlerFor(principal).fetch(new Request('https://node.example.ts.net/w/markview/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/list' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} } } }),
      }));
      const text = await response.text();
      const payload = text.split('\n').filter((l) => l.startsWith('data:')).at(-1)?.slice(5) ?? text;
      return ((JSON.parse(payload) as { result?: { tools: Array<{ name: string }> } }).result?.tools ?? []).map((t) => t.name);
    };
    expect((await list('a')).sort()).toEqual([...REMOTE_TOOL_ALLOWLIST].sort());
    expect(await list('b')).toEqual(['grep_search']);
  });

  it('tool calls during initial indexing get 503 INDEX_PENDING', async () => {
    const h = await harness();
    await start(h);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(h.listenerDeps().readiness()).toEqual({ ready: false, reason: 'INDEX_PENDING' });
    h.status.indexed = true;
    await vi.waitFor(() => {
      expect(h.listenerDeps().readiness()).toEqual({ ready: true });
    });
  });

  it('an index hash that differs from the approved bytes latches INDEX_MISMATCH', async () => {
    const h = await harness();
    h.status.indexed = true;
    h.status.hash = '0'.repeat(16);
    await start(h);
    await vi.waitFor(() => {
      expect(h.listenerDeps().readiness()).toEqual({ ready: false, reason: 'INDEX_MISMATCH' });
    });
  });

  it('a source event after ready latches SOURCE_CHANGED and subsequent calls get 503', async () => {
    const h = await harness();
    h.status.indexed = true;
    await start(h);
    await vi.waitFor(() => {
      expect(h.listenerDeps().readiness()).toEqual({ ready: true });
    });
    h.assemblyDeps().onSourceEvent?.({ type: 'modified', filePath: 'src/a.ts' });
    expect(h.listenerDeps().readiness()).toEqual({ ready: false, reason: 'SOURCE_CHANGED' });
  });

  it('audit records are written to stderr as one JSON line', async () => {
    const h = await harness();
    await start(h);
    h.listenerDeps().audit({ at: 't', tokenId: 'a', workspaceId: 'markview', tool: 'grep_search', outcome: '200', durationMs: 1 });
    const line = h.errorOutput.text().trim().split('\n').at(-1) ?? '';
    expect(JSON.parse(line)).toEqual({ audit: { at: 't', tokenId: 'a', workspaceId: 'markview', tool: 'grep_search', outcome: '200', durationMs: 1 } });
  });

  it('SIGTERM closes listener, bridge and runtime', async () => {
    const h = await harness();
    await start(h);
    h.signals.emit('SIGTERM');
    await vi.waitFor(() => {
      expect(h.exit).toHaveBeenCalledWith(0);
    });
    expect(h.closed).toEqual(['listener', 'bridge', 'runtime']);
  });
});
