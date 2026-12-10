import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadRemoteConfig, RemoteConfigError } from '../../../../src/server/remote/config.js';
import { DEFAULT_REMOTE_LIMITS } from '../../../../src/server/remote/types.js';

const COMMIT = 'a'.repeat(40);

describe('loadRemoteConfig', () => {
  let base: string;
  let clone: string;
  let outside: string;

  beforeEach(async () => {
    base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'nexus-remote-cfg-')));
    clone = path.join(base, 'clone');
    outside = path.join(base, 'outside');
    await mkdir(clone);
    await mkdir(outside);
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  const validConfig = (): Record<string, unknown> => ({
    schemaVersion: 1,
    workspace: { id: 'markview', root: clone, approvedCommit: COMMIT },
    runtimeConfigPath: path.join(outside, 'runtime.json'),
    storageRoot: path.join(outside, 'storage'),
    listen: { port: 9300 },
    externalHost: 'node.tailnet.ts.net',
    tokenFile: path.join(outside, 'tokens.json'),
  });

  const write = async (value: unknown): Promise<string> => {
    const file = path.join(outside, 'remote.json');
    await writeFile(file, typeof value === 'string' ? value : JSON.stringify(value));
    return file;
  };

  const expectReject = async (value: unknown, pattern: RegExp): Promise<void> => {
    const file = await write(value);
    const error = await loadRemoteConfig(file).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RemoteConfigError);
    expect((error as Error).message).toMatch(pattern);
  };

  it('accepts a minimal valid config and fills default limits', async () => {
    const config = await loadRemoteConfig(await write(validConfig()));
    expect(config.limits).toEqual(DEFAULT_REMOTE_LIMITS);
    expect(config.allowedOrigins).toEqual([]);
    expect(config.forbiddenPathProbes).toEqual([]);
    expect(config.workspace.contentScope).toBe('committed');
    expect(config.workspace.root).toBe(clone);
    expect(config.listen.port).toBe(9300);
  });

  it('accepts lowered limits and explicit committed scope', async () => {
    const value = validConfig();
    value.limits = { maxTopK: 10 };
    (value.workspace as Record<string, unknown>).contentScope = 'committed';
    const config = await loadRemoteConfig(await write(value));
    expect(config.limits.maxTopK).toBe(10);
    expect(config.limits.maxResults).toBe(DEFAULT_REMOTE_LIMITS.maxResults);
  });

  it('keeps tokenFile exactly as specified', async () => {
    const target = path.join(outside, 'real-tokens.json');
    await writeFile(target, '{}');
    const link = path.join(outside, 'tokens-link.json');
    await symlink(target, link);
    const value = validConfig();
    value.tokenFile = link;
    const config = await loadRemoteConfig(await write(value));
    expect(config.tokenFile).toBe(link);
  });

  it('rejects a tokenFile inside the clone via a symlinked parent directory', async () => {
    await mkdir(path.join(clone, 'sub'));
    await symlink(path.join(clone, 'sub'), path.join(outside, 'link-dir'));
    const value = validConfig();
    value.tokenFile = path.join(outside, 'link-dir', 'tokens.json');
    await expectReject(value, /tokenFile/);
  });

  it('rejects runtimeConfigPath or storageRoot inside the workspace root', async () => {
    const a = validConfig();
    a.runtimeConfigPath = path.join(clone, 'runtime.json');
    await expectReject(a, /runtimeConfigPath/);
    const b = validConfig();
    b.storageRoot = path.join(clone, '.nexus-remote');
    await expectReject(b, /storageRoot/);
    const c = validConfig();
    c.storageRoot = clone;
    await expectReject(c, /storageRoot/);
  });

  it('treats ..-prefixed child directories as inside the workspace root', async () => {
    const hiddenByPrefix = path.join(clone, '..cache');
    await mkdir(hiddenByPrefix);

    const runtime = validConfig();
    runtime.runtimeConfigPath = path.join(hiddenByPrefix, 'runtime.json');
    await expectReject(runtime, /runtimeConfigPath/);

    const storage = validConfig();
    storage.storageRoot = path.join(hiddenByPrefix, 'storage');
    await expectReject(storage, /storageRoot/);

    const token = validConfig();
    token.tokenFile = path.join(hiddenByPrefix, 'tokens.json');
    await expectReject(token, /tokenFile/);
  });

  it('rejects an external runtimeConfigPath symlink that targets the workspace', async () => {
    const internalConfig = path.join(clone, '.nexus.json');
    await writeFile(internalConfig, '{"private":"workspace config"}');
    const externalLink = path.join(outside, 'runtime-link.json');
    await symlink(internalConfig, externalLink);

    const value = validConfig();
    value.runtimeConfigPath = externalLink;
    const configFile = await write(value);
    const error = await loadRemoteConfig(configFile).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(RemoteConfigError);
    expect((error as Error).message).toMatch(/runtimeConfigPath/);
    expect((error as Error).message).not.toContain('workspace config');
    expect((error as Error).message).not.toContain(clone);
  });

  it('accepts an external runtime config whose path only shares the workspace prefix', async () => {
    const prefixSibling = path.join(base, 'clone-config');
    await mkdir(prefixSibling);
    const value = validConfig();
    value.runtimeConfigPath = path.join(prefixSibling, 'runtime.json');
    await expect(loadRemoteConfig(await write(value))).resolves.toMatchObject({
      runtimeConfigPath: value.runtimeConfigPath,
    });
  });

  it('rejects a workspace root inside storageRoot', async () => {
    const value = validConfig();
    value.storageRoot = base;
    await expectReject(value, /storageRoot/);
  });

  it('rejects contentScope other than committed', async () => {
    for (const scope of ['working-tree', 'x']) {
      const value = validConfig();
      (value.workspace as Record<string, unknown>).contentScope = scope;
      await expectReject(value, /contentScope/);
    }
  });

  it('rejects unknown keys at any level', async () => {
    const top = validConfig();
    top.bindAddress = '0.0.0.0';
    await expectReject(top, /bindAddress/);
    const listen = validConfig();
    listen.listen = { port: 9300, host: '0.0.0.0' };
    await expectReject(listen, /listen\.host/);
    const ws = validConfig();
    (ws.workspace as Record<string, unknown>).extra = true;
    await expectReject(ws, /workspace\.extra/);
    const limits = validConfig();
    limits.limits = { foo: 1 };
    await expectReject(limits, /limits\.foo/);
  });

  it('rejects limits above defaults or non-positive/non-integer', async () => {
    for (const bad of [{ maxTopK: 51 }, { maxTopK: 0 }, { maxTopK: 1.5 }, { maxBodyBytes: '10' }]) {
      const value = validConfig();
      value.limits = bad;
      await expectReject(value, /limits\./);
    }
  });

  it('rejects invalid ids, commit and port', async () => {
    const id = validConfig();
    (id.workspace as Record<string, unknown>).id = 'Bad_Id';
    await expectReject(id, /workspace\.id/);
    for (const commit of ['a'.repeat(39), 'A'.repeat(40)]) {
      const value = validConfig();
      (value.workspace as Record<string, unknown>).approvedCommit = commit;
      await expectReject(value, /approvedCommit/);
    }
    for (const port of [0, 65536, '80']) {
      const value = validConfig();
      value.listen = { port };
      await expectReject(value, /listen\.port/);
    }
  });

  it('rejects relative paths', async () => {
    const value = validConfig();
    value.tokenFile = 'tokens.json';
    await expectReject(value, /tokenFile/);
    const ws = validConfig();
    (ws.workspace as Record<string, unknown>).root = 'clone';
    await expectReject(ws, /workspace\.root/);
  });

  it('rejects externalHost with scheme, path or whitespace', async () => {
    for (const host of ['https://node.ts.net', 'node.ts.net/x', 'node ts.net', '']) {
      const value = validConfig();
      value.externalHost = host;
      await expectReject(value, /externalHost/);
    }
  });

  it('rejects schemaVersion other than 1', async () => {
    const value = validConfig();
    value.schemaVersion = 2;
    await expectReject(value, /schemaVersion/);
  });

  it('rejects non-JSON without echoing content', async () => {
    const file = await write('{"secret-value": ');
    const error = await loadRemoteConfig(file).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RemoteConfigError);
    expect((error as Error).message).not.toContain('secret-value');
  });

  it('rejects a missing workspace root', async () => {
    const value = validConfig();
    (value.workspace as Record<string, unknown>).root = path.join(base, 'missing');
    await expectReject(value, /workspace\.root/);
  });
});
