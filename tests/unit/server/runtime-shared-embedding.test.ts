import { lstat, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadConfig } from '../../../src/config/index.js';
import { createRuntimeAssembly } from '../../../src/server/runtime-assembly.js';
import { SharedEmbeddingStore } from '../../../src/storage/shared-embedding/store.js';
import { createSyntheticProvider, syntheticEmbeddingConfig } from '../../benchmarks/performance/synthetic-provider.js';

describe('runtime shared embedding cache wiring (#300)', () => {
  let directory: string;
  let root: string;
  let sharedDir: string;

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), 'nexus-runtime-shared-')));
    root = join(directory, 'project');
    sharedDir = join(directory, 'shared-cache');
    await mkdir(join(root, '.git', 'objects'), { recursive: true });
    await writeFile(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  });

  const assemble = async (env: Record<string, string>) => {
    const config = await loadConfig({ projectRoot: root, env: { NEXUS_SHARED_EMBEDDING_CACHE_DIR: sharedDir, ...env } });
    return createRuntimeAssembly({ ...config, embedding: syntheticEmbeddingConfig }, { createEmbeddingProvider: createSyntheticProvider });
  };

  it('does not construct a store or directory when disabled', async () => {
    const open = vi.spyOn(SharedEmbeddingStore, 'open');
    const assembly = await assemble({});
    try {
      expect(assembly.options.sharedEmbeddingStatus?.()).toEqual({ state: 'disabled' });
      expect(open).not.toHaveBeenCalled();
      await expect(lstat(sharedDir)).rejects.toThrow();
    } finally { await assembly.runtime.close(); }
  });

  it('constructs an active tier for a Git project when enabled and closes it on runtime close', async () => {
    const close = vi.spyOn(SharedEmbeddingStore.prototype, 'close');
    const assembly = await assemble({ NEXUS_SHARED_EMBEDDING_CACHE: 'true' });
    try {
      expect(assembly.options.sharedEmbeddingStatus?.()).toEqual({ state: 'active' });
    } finally { await assembly.runtime.close(); }
    expect(close).toHaveBeenCalled();
  });

  it('reports inactive scope_unavailable for a non-Git project', async () => {
    await rm(join(root, '.git'), { recursive: true });
    await writeFile(join(root, '.git'), 'garbage\n');
    const assembly = await assemble({ NEXUS_SHARED_EMBEDDING_CACHE: 'true' });
    try {
      expect(assembly.options.sharedEmbeddingStatus?.()).toEqual({ state: 'inactive', reason: 'scope_unavailable' });
    } finally { await assembly.runtime.close(); }
  });
});
