import type { EventEmitter } from 'node:events';
import type { Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

import { loadConfig } from '../../config/index.js';
import { createV2McpHandler } from '../../server/http-v2/server-factory.js';
import type { FetchLikeHandler } from '../../server/http-v2/transport.js';
import { createV1RuntimeToolBridge, type V1RuntimeToolBridge } from '../../server/http-v2/v1-runtime-bridge.js';
import { createStaticTokenAuthenticator, generateRemoteToken } from '../../server/remote/auth.js';
import { loadRemoteConfig, type RemoteConfig } from '../../server/remote/config.js';
import { loadApprovedTree, verifyClonePreconditions } from '../../server/remote/git.js';
import { startRemoteListener, type AuditRecord, type RemoteListenerHandle } from '../../server/remote/listener.js';
import { createRedactor, installRedactingStreams } from '../../server/remote/log-redaction.js';
import { assertProcessIsolation } from '../../server/remote/process-guard.js';
import { checkIndexConsistency, createRemoteReadiness, isRuntimeSettled, sweepApprovedSources, type RemoteReadiness } from '../../server/remote/readiness.js';
import {
  applyRemoteOverrides,
  assertRemoteEffectiveConfig,
  ensureStorageBinding,
  listIgnoredEntries,
} from '../../server/remote/runtime-config.js';
import { createSlotGate } from '../../server/remote/slots.js';
import { createSourceBoundary, isDeniedPath, type SourceBoundary } from '../../server/remote/source-boundary.js';
import { loadTokenFile } from '../../server/remote/token-file.js';
import { createRemoteToolHandlers, remoteErrorResult } from '../../server/remote/tools.js';
import type { RemotePrincipal } from '../../server/remote/types.js';
import { createRuntimeAssembly } from '../../server/runtime-assembly.js';
import type { RuntimeAssembly } from '../../server/runtime/assembly-types.js';
import { setWriterLeaseLostHandler } from '../../server/runtime/writer-lease-loss.js';
import type { ToolName } from '../../server/tools/registry/definitions.js';
import type { ToolHandler } from '../../server/tools/types.js';

const DEFAULT_POLL_INTERVAL_MS = 1000;
const DEFAULT_SOURCE_SWEEP_INTERVAL_MS = 5000;
const REMOTE_INSTRUCTIONS = 'Nexus remote read-only MCP server for one approved workspace commit.';

export interface ServeRemoteCliDependencies {
  readonly output: Writable;
  readonly errorOutput: Writable;
  readonly exit: (code: number) => void;
  readonly signalSource: EventEmitter;
  readonly uid?: number;
  readonly pollIntervalMs?: number;
  /** Interval of the post-readiness approved-source sweep (default 5000 ms). */
  readonly sourceSweepIntervalMs?: number;
  readonly loadRemoteConfig?: typeof loadRemoteConfig;
  readonly installRedactingStreams?: typeof installRedactingStreams;
  readonly assertProcessIsolation?: typeof assertProcessIsolation;
  readonly verifyClonePreconditions?: typeof verifyClonePreconditions;
  readonly loadApprovedTree?: typeof loadApprovedTree;
  readonly listIgnoredEntries?: typeof listIgnoredEntries;
  readonly createSourceBoundary?: typeof createSourceBoundary;
  readonly loadTokenFile?: typeof loadTokenFile;
  readonly loadConfig?: typeof loadConfig;
  readonly assertRemoteEffectiveConfig?: typeof assertRemoteEffectiveConfig;
  readonly ensureStorageBinding?: typeof ensureStorageBinding;
  readonly createRuntimeAssembly?: typeof createRuntimeAssembly;
  readonly createToolBridge?: typeof createV1RuntimeToolBridge;
  readonly createMcpHandler?: typeof createV2McpHandler;
  readonly startListener?: typeof startRemoteListener;
}

/** Startup failure naming the check that refused; the cause message never carries tokens and is redacted on output. */
class StartupError extends Error {
  constructor(readonly check: string, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = 'StartupError';
  }
}

const step = async <T>(check: string, work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw error instanceof StartupError ? error : new StartupError(check, error);
  }
};

const printHelp = (output: Writable): void => {
  output.write(`Usage: nexus serve-remote --config <path>
       nexus serve-remote --generate-token

Start the remote read-only MCP server for one approved workspace commit (private network, token auth).
It binds only to 127.0.0.1 and is meant to sit behind \`tailscale serve\`.

Options:
  --config <path>     Remote config file (outside the workspace clone)
  --generate-token    Print a new token and its sha256 for the token file, then exit
  -h, --help          Show this help
`);
};

/** Readiness polling (design §6.5 steps 3–4). Stops once ready or latched. */
async function pollReadiness(opts: {
  readonly readiness: RemoteReadiness;
  readonly assembly: RuntimeAssembly;
  readonly boundary: SourceBoundary;
  readonly indexStatus: ToolHandler;
  readonly intervalMs: number;
  readonly sweepIntervalMs: number;
  readonly signal: AbortSignal;
}): Promise<void> {
  const { readiness, assembly, boundary } = opts;
  const indexStatus = async (): Promise<Record<string, unknown>> => {
    const result = await opts.indexStatus({});
    if (result.isError === true || result.structuredContent === undefined) throw new Error('index status unavailable');
    return result.structuredContent;
  };
  while (!opts.signal.aborted && !readiness.isLatched()) {
    try {
      if (await isRuntimeSettled(assembly.diagnostics, indexStatus)) {
        const expected = readiness.sourceEventCount();
        const files = (await assembly.diagnostics.metadataStore.getAllFileNodes())
          .filter((node) => !node.isDirectory)
          .map((node) => ({ path: node.path, hash: node.hash }));
        if ((await checkIndexConsistency(files, boundary)) === 'mismatch') {
          readiness.latch('INDEX_MISMATCH');
          return;
        }
        if (readiness.markReady(expected)) {
          await sweepApprovedSources({ readiness, boundary, intervalMs: opts.sweepIntervalMs, signal: opts.signal });
          return;
        }
      } else {
        readiness.setPending('INDEX_PENDING');
      }
    } catch {
      readiness.setPending('STORAGE_UNAVAILABLE');
    }
    try {
      await sleep(opts.intervalMs, undefined, { signal: opts.signal });
    } catch {
      return;
    }
  }
}

export const runServeRemoteCli = async (
  argv: string[],
  env: NodeJS.ProcessEnv,
  deps: ServeRemoteCliDependencies,
): Promise<void> => {
  let values: { config?: string; 'generate-token'?: boolean; help?: boolean };
  try {
    ({ values } = parseArgs({
      args: argv,
      options: { config: { type: 'string' }, 'generate-token': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
      strict: true,
    }));
  } catch (error) {
    deps.errorOutput.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
    deps.exit(1);
    return;
  }
  if (values.help === true) {
    printHelp(deps.output);
    return;
  }
  if (values['generate-token'] === true) {
    const { token, sha256Hex } = generateRemoteToken();
    deps.output.write(`token: ${token}\nsha256: ${sha256Hex}\n`);
    deps.output.write('Store only the sha256 in the token file; give the token to the client through a secret store.\n');
    deps.exit(0);
    return;
  }
  const configPath = values.config;
  if (configPath === undefined) {
    deps.errorOutput.write('Error: serve-remote requires --config <path>\n');
    deps.exit(1);
    return;
  }

  const uid = deps.uid ?? process.getuid?.() ?? 0;
  let assembly: RuntimeAssembly | undefined;
  let bridge: V1RuntimeToolBridge | undefined;
  let listener: RemoteListenerHandle | undefined;
  const polling = new AbortController();

  try {
    // 1. Config and redaction of every managed log sink.
    const remote: RemoteConfig = await step('remote config', () => (deps.loadRemoteConfig ?? loadRemoteConfig)(configPath));
    const home = env.HOME ?? '';
    const redact = createRedactor([[remote.workspace.root, '<workspace>'], [remote.storageRoot, '<storage>'], [home, '<home>']]);
    (deps.installRedactingStreams ?? installRedactingStreams)(redact);

    // 2. Process isolation (includes the NEXUS_* refusal).
    await step('process isolation', () => (deps.assertProcessIsolation ?? assertProcessIsolation)({
      env, uid, workspaceRoot: remote.workspace.root, probes: remote.forbiddenPathProbes,
    }));

    // 3. Committed source boundary.
    const readiness = createRemoteReadiness();
    const root = remote.workspace.root;
    await step('workspace clone', () => (deps.verifyClonePreconditions ?? verifyClonePreconditions)(root, remote.workspace.approvedCommit));
    const tree = await step('workspace clone', () => (deps.loadApprovedTree ?? loadApprovedTree)(root, remote.workspace.approvedCommit));
    const boundary = await step('approved source', () => (deps.createSourceBoundary ?? createSourceBoundary)({
      root, approvedTree: tree, onMismatch: () => readiness.latch('SOURCE_MISMATCH'),
    }));
    if ((await step('approved source', () => boundary.verifyAll())) !== 'ok') {
      throw new StartupError('approved source', new Error('an approved file is missing or differs from the approved commit'));
    }
    const ignored = await step('workspace clone', () => (deps.listIgnoredEntries ?? listIgnoredEntries)(root));
    const extraIgnores = [...ignored, ...[...tree.keys()].filter(isDeniedPath)];

    // 4. Tokens.
    const tokens = await step('token file', () => (deps.loadTokenFile ?? loadTokenFile)(remote.tokenFile, {
      workspaceIds: new Set([remote.workspace.id]), uid,
    }));

    // 5. Runtime configuration: config file only, empty environment, forced overrides, effective check.
    const loaded = await step('runtime config', () => (deps.loadConfig ?? loadConfig)({
      projectRoot: root, configFilePath: remote.runtimeConfigPath, env: {}, transportMode: 'v2-http',
    }));
    const config = applyRemoteOverrides(loaded, remote, extraIgnores);
    await step('runtime config', () => (deps.assertRemoteEffectiveConfig ?? assertRemoteEffectiveConfig)(config, remote));
    await step('storage', () => (deps.ensureStorageBinding ?? ensureStorageBinding)(remote.storageRoot, {
      workspaceId: remote.workspace.id, approvedCommit: remote.workspace.approvedCommit,
    }));

    // 6. Runtime.
    setWriterLeaseLostHandler((error) => {
      deps.errorOutput.write(`Error: storage writer lease lost: ${error.message}\n`);
      deps.exit(75);
    });
    const created = await step('runtime', () => (deps.createRuntimeAssembly ?? createRuntimeAssembly)(config, {
      metricsHttp: 'disabled',
      logRedactor: redact,
      onSourceEvent: () => {
        readiness.recordSourceEvent();
        readiness.latch('SOURCE_CHANGED');
      },
      watcherStartFailure: 'fatal',
    }));
    assembly = created;
    await step('runtime', () => created.runtime.initialize());
    const toolBridge = await step('runtime', () => (deps.createToolBridge ?? createV1RuntimeToolBridge)(created.runtime.createServer()));
    bridge = toolBridge;

    // 7. Remote tool surface and listener.
    const remoteHandlers = createRemoteToolHandlers({
      base: toolBridge.handlers,
      boundary,
      limits: remote.limits,
      sensitiveLiterals: [root, remote.storageRoot, home],
      isLatched: () => readiness.isLatched(),
      latch: (reason) => readiness.latch(reason),
    });
    const createHandler = deps.createMcpHandler ?? createV2McpHandler;
    const handlers = new Map<string, FetchLikeHandler>();
    for (const entry of tokens) {
      handlers.set(entry.id, createHandler({
        handlers: remoteHandlers as unknown as Record<ToolName, ToolHandler>,
        limits: { topK: remote.limits.maxTopK, maxResults: remote.limits.maxResults },
        registration: {
          toolNames: [...entry.principal.tools],
          resultMapper: (result) => result,
          argumentErrorResult: () => remoteErrorResult('REMOTE_INVALID_ARGUMENT'),
        },
        instructions: REMOTE_INSTRUCTIONS,
      }));
    }
    const noTools: FetchLikeHandler = { fetch: () => Promise.resolve(new Response(null, { status: 404 })) };
    listener = await step('listener', () => (deps.startListener ?? startRemoteListener)({
      port: remote.listen.port,
      workspaceId: remote.workspace.id,
      externalHost: remote.externalHost,
      allowedOrigins: remote.allowedOrigins,
      limits: remote.limits,
      authenticate: createStaticTokenAuthenticator(tokens, () => new Date()),
      readiness: () => readiness.state(),
      slots: createSlotGate(remote.limits),
      handlerFor: (principal: RemotePrincipal) => handlers.get(principal.id) ?? noTools,
      audit: (record: AuditRecord) => {
        deps.errorOutput.write(`${JSON.stringify({ audit: record })}\n`);
      },
    }));
    deps.output.write(`nexus serve-remote listening on 127.0.0.1:${String(listener.port())}\n`);

    // 8. Readiness polling.
    void pollReadiness({
      readiness, assembly: created, boundary, indexStatus: toolBridge.handlers.index_status,
      intervalMs: deps.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS,
      sweepIntervalMs: deps.sourceSweepIntervalMs ?? DEFAULT_SOURCE_SWEEP_INTERVAL_MS, signal: polling.signal,
    });

    // 9. Shutdown.
    let shuttingDown = false;
    const shutdown = (): void => {
      if (shuttingDown) return;
      shuttingDown = true;
      polling.abort();
      void (async () => {
        await listener?.close();
        await bridge?.close();
        await assembly?.runtime.close();
        deps.exit(0);
      })().catch((error: unknown) => {
        deps.errorOutput.write(`Error: shutdown failed: ${error instanceof Error ? error.message : String(error)}\n`);
        deps.exit(1);
      });
    };
    deps.signalSource.once('SIGINT', shutdown);
    deps.signalSource.once('SIGTERM', shutdown);
  } catch (error) {
    polling.abort();
    await listener?.close().catch(() => undefined);
    await bridge?.close().catch(() => undefined);
    await assembly?.runtime.close().catch(() => undefined);
    const check = error instanceof StartupError ? error.check : 'startup';
    const message = error instanceof Error ? error.message : String(error);
    deps.errorOutput.write(`Error: serve-remote ${check} check failed: ${message}\n`);
    deps.exit(1);
  }
};

export const main = async (args: string[] = process.argv.slice(2)): Promise<void> => {
  await runServeRemoteCli(args, process.env, {
    output: process.stdout,
    errorOutput: process.stderr,
    exit: process.exit.bind(process),
    signalSource: process,
  });
};
