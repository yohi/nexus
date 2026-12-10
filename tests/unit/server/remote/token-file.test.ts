import { createHash } from 'node:crypto';
import { chmod, lstat, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadTokenFile, TokenFileError } from '../../../../src/server/remote/token-file.js';
import { REMOTE_TOOL_ALLOWLIST } from '../../../../src/server/remote/types.js';

const isRoot = process.getuid?.() === 0;
const uid = process.getuid?.() ?? 0;
const hashOf = (value: string): string => createHash('sha256').update(value).digest('hex');
const H1 = hashOf('one');
const H2 = hashOf('two');

describe.skipIf(isRoot)('loadTokenFile', () => {
  let dir: string;
  let file: string;
  const ctx = (): { workspaceIds: ReadonlySet<string>; uid: number } => ({ workspaceIds: new Set(['markview']), uid });

  beforeEach(async () => {
    const base = await mkdtemp(path.join(os.tmpdir(), 'nexus-tokens-'));
    dir = path.join(base, 'secrets');
    await mkdir(dir, { mode: 0o700 });
    file = path.join(dir, 'tokens.json');
  });

  afterEach(async () => {
    await rm(path.dirname(dir), { recursive: true, force: true });
  });

  const writeTokens = async (value: unknown, mode = 0o600): Promise<void> => {
    await writeFile(file, typeof value === 'string' ? value : JSON.stringify(value));
    await chmod(file, mode);
  };
  const valid = (overrides: Record<string, unknown> = {}): unknown => ({
    schemaVersion: 1,
    tokens: [{ id: 'laptop', sha256: H1, workspaces: ['markview'], ...overrides }],
  });
  const expectReject = async (pattern: RegExp): Promise<TokenFileError> => {
    const error = await loadTokenFile(file, ctx()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TokenFileError);
    expect((error as Error).message).toMatch(pattern);
    return error as TokenFileError;
  };

  it('loads a valid file with tools defaulting to the full allowlist', async () => {
    await writeTokens(valid());
    const entries = await loadTokenFile(file, ctx());
    expect(entries).toHaveLength(1);
    expect(entries[0]?.id).toBe('laptop');
    expect(entries[0]?.sha256.toString('hex')).toBe(H1);
    expect([...(entries[0]?.principal.tools ?? [])].sort()).toEqual([...REMOTE_TOOL_ALLOWLIST].sort());
    expect([...(entries[0]?.principal.workspaces ?? [])]).toEqual(['markview']);
  });

  it('keeps a restricted tool subset and notAfter', async () => {
    await writeTokens(valid({ tools: ['grep_search'], notAfter: '2030-01-01T00:00:00.000Z' }));
    const [entry] = await loadTokenFile(file, ctx());
    expect([...(entry?.principal.tools ?? [])]).toEqual(['grep_search']);
    expect(entry?.principal.notAfter?.toISOString()).toBe('2030-01-01T00:00:00.000Z');
  });

  it('rejects a symlink at the specified path', async () => {
    const target = path.join(dir, 'real.json');
    await writeFile(target, JSON.stringify(valid()));
    await chmod(target, 0o600);
    await symlink(target, file);
    await expectReject(/symlink|regular file/);
  });

  it('rejects a file swapped between lstat and open', async () => {
    await writeTokens(valid());
    const real = await lstat(file);
    const error = await loadTokenFile(file, ctx(), {
      lstat: () => Promise.resolve(Object.assign(Object.create(Object.getPrototypeOf(real) as object) as object, real, { ino: real.ino + 1 }) as typeof real),
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TokenFileError);
    expect((error as Error).message).toMatch(/changed/);
  });

  it('rejects a group/other-writable parent directory', async () => {
    await writeTokens(valid());
    await chmod(dir, 0o777);
    await expectReject(/directory/);
  });

  it('rejects group or other permission bits', async () => {
    for (const mode of [0o640, 0o604]) {
      await writeTokens(valid(), mode);
      await expectReject(/permission/);
    }
  });

  it('accepts modes 0600 and 0400', async () => {
    for (const mode of [0o600, 0o400]) {
      await rm(file, { force: true });
      await writeTokens(valid(), mode);
      await expect(loadTokenFile(file, ctx())).resolves.toHaveLength(1);
    }
  });

  it('rejects owner mismatch', async () => {
    await writeTokens(valid());
    const error = await loadTokenFile(file, { workspaceIds: new Set(['markview']), uid: uid + 1 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TokenFileError);
    expect((error as Error).message).toMatch(/owner|owned/);
  });

  it('rejects content rule violations', async () => {
    const cases: Array<[unknown, RegExp]> = [
      [{ schemaVersion: 1, tokens: [{ id: 'a', sha256: H1, workspaces: ['markview'] }, { id: 'a', sha256: H2, workspaces: ['markview'] }] }, /duplicate id/],
      [{ schemaVersion: 1, tokens: [{ id: 'a', sha256: H1, workspaces: ['markview'] }, { id: 'b', sha256: H1, workspaces: ['markview'] }] }, /duplicate hash/],
      [valid({ sha256: H1.slice(1) }), /sha256/],
      [valid({ sha256: H1.toUpperCase() }), /sha256/],
      [{ schemaVersion: 1, tokens: [] }, /at least one/],
      [valid({ workspaces: ['other'] }), /workspace/],
      [valid({ workspaces: [] }), /workspace/],
      [valid({ tools: ['reindex'] }), /tool/],
      [valid({ tools: ['get_definition'] }), /tool/],
      [valid({ notAfter: 'tomorrow' }), /notAfter/],
      [valid({ extra: 1 }), /unknown key/],
      [{ schemaVersion: 2, tokens: [] }, /schemaVersion/],
      [valid({ id: 'Bad_Id' }), /id/],
      ['{not json', /JSON/],
    ];
    for (const [value, pattern] of cases) {
      await rm(file, { force: true });
      await writeTokens(value);
      await expectReject(pattern);
    }
  });

  it('error messages never contain the sha256 value', async () => {
    await writeTokens({ schemaVersion: 1, tokens: [{ id: 'a', sha256: H1, workspaces: ['markview'] }, { id: 'b', sha256: H1, workspaces: ['markview'] }] });
    const error = await expectReject(/duplicate hash/);
    expect(error.message).not.toContain(H1);
  });
});
