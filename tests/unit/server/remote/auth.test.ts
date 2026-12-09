import crypto, { createHash } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createStaticTokenAuthenticator, generateRemoteToken } from '../../../../src/server/remote/auth.js';
import type { TokenEntry } from '../../../../src/server/remote/token-file.js';
import { REMOTE_TOOL_ALLOWLIST, type RemoteToolName } from '../../../../src/server/remote/types.js';

const entryFor = (id: string, token: string, notAfter?: Date): TokenEntry => ({
  id,
  sha256: createHash('sha256').update(token).digest(),
  principal: {
    id,
    workspaces: new Set(['markview']),
    tools: new Set<RemoteToolName>(REMOTE_TOOL_ALLOWLIST),
    ...(notAfter === undefined ? {} : { notAfter }),
  },
});

describe('createStaticTokenAuthenticator', () => {
  const now = new Date('2026-12-10T00:00:00.000Z');
  const tokenA = generateRemoteToken().token;
  const tokenB = generateRemoteToken().token;
  const other = generateRemoteToken().token;
  const auth = createStaticTokenAuthenticator([entryFor('a', tokenA), entryFor('b', tokenB)], () => now);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('accepts the matching token', async () => {
    const result = await auth(`Bearer ${tokenB}`);
    expect(result.ok).toBe(true);
    expect(result.ok && result.principal.id).toBe('b');
  });

  it('returns a Promise', () => {
    const result = auth(`Bearer ${tokenA}`);
    expect(result).toBeInstanceOf(Promise);
  });

  it('rejects missing header, wrong scheme, malformed token, unknown token', async () => {
    for (const header of [undefined, '', `Basic ${tokenA}`, 'Bearer nxr_short', `Bearer ${other}`, `Bearer ${tokenA.slice(4)}`]) {
      expect((await auth(header)).ok).toBe(false);
    }
  });

  it('scheme is case-insensitive', async () => {
    expect((await auth(`bearer ${tokenA}`)).ok).toBe(true);
    expect((await auth(`BEARER ${tokenA}`)).ok).toBe(true);
  });

  it('rejects extra whitespace, trailing newline and comma-joined headers', async () => {
    for (const header of [`Bearer  ${tokenA}`, ` Bearer ${tokenA}`, `Bearer ${tokenA}\n`, `Bearer ${tokenA} `, `Bearer ${tokenA}, Bearer ${tokenA}`]) {
      expect((await auth(header)).ok).toBe(false);
    }
  });

  it('rejects an expired token and accepts before notAfter', async () => {
    const expired = createStaticTokenAuthenticator([entryFor('x', tokenA, new Date(now.getTime() - 1))], () => now);
    expect((await expired(`Bearer ${tokenA}`)).ok).toBe(false);
    const valid = createStaticTokenAuthenticator([entryFor('x', tokenA, new Date(now.getTime() + 1))], () => now);
    expect((await valid(`Bearer ${tokenA}`)).ok).toBe(true);
  });

  it('compares against every entry', async () => {
    const spy = vi.spyOn(crypto, 'timingSafeEqual');
    await auth(`Bearer ${other}`);
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockClear();
    await auth(`Bearer ${tokenA}`);
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('generateRemoteToken', () => {
  it('returns a token in the documented format with its sha256', () => {
    const { token, sha256Hex } = generateRemoteToken();
    expect(token).toMatch(/^nxr_[A-Za-z0-9_-]{43}$/);
    expect(createHash('sha256').update(token).digest('hex')).toBe(sha256Hex);
    expect(generateRemoteToken().token).not.toBe(token);
  });
});
