import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RemoteConfigError } from '../../../../src/server/remote/config.js';
import { assertProcessIsolation } from '../../../../src/server/remote/process-guard.js';

const isRoot = process.getuid?.() === 0;
const uid = process.getuid?.() ?? 0;

describe.skipIf(isRoot)('assertProcessIsolation', () => {
  let base: string;
  let workspace: string;

  beforeEach(async () => {
    base = await mkdtemp(path.join(os.tmpdir(), 'nexus-guard-'));
    workspace = path.join(base, 'clone');
    await mkdir(workspace);
    await writeFile(path.join(workspace, 'a.ts'), 'a');
    await chmod(workspace, 0o555);
  });
  afterEach(async () => {
    await chmod(workspace, 0o755).catch(() => undefined);
    await rm(base, { recursive: true, force: true });
  });

  const run = (overrides: Partial<Parameters<typeof assertProcessIsolation>[0]> = {}) =>
    assertProcessIsolation({ env: { PATH: '/usr/bin', LANCEDB_LOG: 'off' }, uid, workspaceRoot: workspace, probes: [], ...overrides });

  it('accepts a read-only workspace and a missing probe', async () => {
    await expect(run({ probes: [path.join(base, 'missing-home')] })).resolves.toBeUndefined();
  });

  it('rejects NEXUS_* env', async () => {
    await expect(run({ env: { NEXUS_STORAGE_ROOT_DIR: '/x' } })).rejects.toThrow(RemoteConfigError);
    await expect(run({ env: { NEXUS_STORAGE_ROOT_DIR: '/x' } })).rejects.toThrow(/NEXUS_/);
  });

  it('requires LANCEDB_LOG=off because native logs bypass redaction', async () => {
    await expect(run({ env: { PATH: '/usr/bin' } })).rejects.toThrow(/LANCEDB_LOG/);
    await expect(run({ env: { PATH: '/usr/bin', LANCEDB_LOG: 'warn' } })).rejects.toThrow(/LANCEDB_LOG/);
  });

  it('rejects uid 0', async () => {
    await expect(run({ uid: 0 })).rejects.toThrow(/root|UID 0/i);
  });

  it('rejects a writable workspace', async () => {
    await chmod(workspace, 0o755);
    await expect(run()).rejects.toThrow(/writable/);
  });

  it('rejects a readable probe', async () => {
    const probe = path.join(base, 'developer-home');
    await mkdir(probe);
    await expect(run({ probes: [probe] })).rejects.toThrow(/probe/);
  });

  it('error messages do not contain the probe path', async () => {
    const probe = path.join(base, 'developer-home');
    await mkdir(probe);
    const error = await run({ probes: [probe] }).catch((e: unknown) => e);
    expect((error as Error).message).not.toContain(probe);
  });
});
