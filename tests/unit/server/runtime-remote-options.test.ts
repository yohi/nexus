import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadConfig } from '../../../src/config/index.js';
import { FileWatcher } from '../../../src/indexer/watcher.js';
import { MetricsHttpServer } from '../../../src/observability/metrics-server.js';
import { RegistrationClient } from '../../../src/observability/registration-client.js';
import { createRuntimeAssembly } from '../../../src/server/runtime-assembly.js';
import type { RuntimeAssemblyDependencies } from '../../../src/server/runtime/assembly-types.js';
import { createRuntimeLogging } from '../../../src/server/runtime/logging.js';
import { createSyntheticProvider, syntheticEmbeddingConfig } from '../../benchmarks/performance/synthetic-provider.js';

describe('remote runtime options (#389)', () => {
  let directory: string;
  let root: string;
  let storage: string;
  let registrationStart: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), 'nexus-runtime-remote-')));
    root = join(directory, 'project');
    storage = join(directory, 'storage');
    await mkdir(join(root, 'src'), { recursive: true });
    await writeFile(join(root, 'src', 'a.ts'), 'export const a = 1;\n');
    registrationStart = vi.spyOn(RegistrationClient.prototype, 'start').mockImplementation(() => undefined);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  });

  const assemble = async (deps: Partial<RuntimeAssemblyDependencies> = {}) => {
    const config = await loadConfig({ projectRoot: root, env: { NEXUS_STORAGE_ROOT_DIR: storage, NEXUS_STORAGE_METADATA_DB_PATH: join(storage, 'metadata.db'), NEXUS_STORAGE_VECTOR_DB_PATH: join(storage, 'vectors') } });
    return createRuntimeAssembly({ ...config, embedding: syntheticEmbeddingConfig }, { createEmbeddingProvider: createSyntheticProvider, ...deps });
  };
  const exists = (target: string): Promise<boolean> => stat(target).then(() => true, () => false);

  it('remote runtime does not start a metrics HTTP server, write a metrics port file or register with the aggregator', async () => {
    const metricsStart = vi.spyOn(MetricsHttpServer.prototype, 'start');
    const assembly = await assemble({ metricsHttp: 'disabled' });
    try {
      await assembly.runtime.initialize();
      expect(metricsStart).not.toHaveBeenCalled();
      expect(registrationStart).not.toHaveBeenCalled();
      expect(await exists(join(storage, 'metrics.port'))).toBe(false);
      expect(assembly.runtime.registrationClient ?? null).toBeNull();
    } finally { await assembly.runtime.close(); }
  });

  it('local runtime retains automatic metrics port assignment', async () => {
    const metricsStart = vi.spyOn(MetricsHttpServer.prototype, 'start');
    const assembly = await assemble();
    try {
      await assembly.runtime.initialize();
      expect(metricsStart).toHaveBeenCalledWith(0);
      expect(await exists(join(storage, 'metrics.port'))).toBe(true);
    } finally { await assembly.runtime.close(); }
  });

  it('logRedactor is applied to every runtime log line written by the assembly', async () => {
    const assembly = await assemble({ logRedactor: (text) => `R:${text.replaceAll(root, '<workspace>')}` });
    try {
      await assembly.runtime.initialize();
      await vi.waitFor(async () => {
        expect((await readFile(join(storage, 'indexer.log'), 'utf8')).length).toBeGreaterThan(0);
      }, { timeout: 10_000 });
    } finally { await assembly.runtime.close(); }
    const lines = (await readFile(join(storage, 'indexer.log'), 'utf8')).split('\n').filter((line) => line.length > 0);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).toMatch(/^\[[^\]]+\] R:/);
  });

  it('logRedactor is applied to indexer.log and its rotations', async () => {
    const literal = join(directory, 'secret-root');
    const logDir = join(directory, 'logs');
    await mkdir(logDir, { recursive: true });
    const logging = createRuntimeLogging(logDir, { redact: (text) => text.replaceAll(literal, '<workspace>') });
    const padding = 'x'.repeat(1000);
    for (let index = 0; index < 12_000; index += 1) logging.onLog(`${literal} ${padding} ${String(index)}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await logging.close();
    const files = (await readdir(logDir)).filter((name) => name.startsWith('indexer.log'));
    expect(files.length).toBeGreaterThan(1);
    for (const name of files) expect(await readFile(join(logDir, name), 'utf8')).not.toContain(literal);
  });

  it('local runtime logging is unchanged', async () => {
    const logDir = join(directory, 'plain-logs');
    await mkdir(logDir, { recursive: true });
    const logging = createRuntimeLogging(logDir);
    logging.onLog(`message at ${root}`);
    await logging.close();
    expect(await readFile(join(logDir, 'indexer.log'), 'utf8')).toMatch(new RegExp(`^\\[[^\\]]+\\] message at ${root.replaceAll('/', '\\/')}\\n$`));
  });

  it('onSourceEvent fires for a source change once the watcher runs', async () => {
    const events: Array<{ type: string; filePath: string }> = [];
    const assembly = await assemble({ metricsHttp: 'disabled', onSourceEvent: (event) => events.push(event) });
    try {
      await assembly.runtime.initialize();
      await writeFile(join(root, 'src', 'a.ts'), 'export const a = 2;\n');
      await vi.waitFor(() => {
        expect(events.some((event) => event.filePath === join('src', 'a.ts'))).toBe(true);
      }, { timeout: 10_000 });
    } finally { await assembly.runtime.close(); }
  });

  it('watcherStartFailure fatal rejects initialize on EMFILE and ENOSPC', async () => {
    for (const code of ['EMFILE', 'ENOSPC']) {
      const spy = vi.spyOn(FileWatcher.prototype, 'start').mockRejectedValue(Object.assign(new Error(code), { code }));
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const assembly = await assemble({ metricsHttp: 'disabled', watcherStartFailure: 'fatal' });
      try {
        await expect(assembly.runtime.initialize()).rejects.toThrow(code);
      } finally {
        await assembly.runtime.close();
        spy.mockRestore();
      }
    }
  });

  it('default warn keeps today\'s non-fatal behaviour', async () => {
    vi.spyOn(FileWatcher.prototype, 'start').mockRejectedValue(Object.assign(new Error('EMFILE'), { code: 'EMFILE' }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const assembly = await assemble({ metricsHttp: 'disabled' });
    try {
      await expect(assembly.runtime.initialize()).resolves.toBeUndefined();
    } finally { await assembly.runtime.close(); }
  });
});
