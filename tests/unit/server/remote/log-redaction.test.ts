import { afterEach, describe, expect, it, vi } from 'vitest';

import { createRedactor, installRedactingStreams } from '../../../../src/server/remote/log-redaction.js';

const TOKEN = `nxr_${'a1B2-_'.repeat(7)}x`;

describe('createRedactor', () => {
  it('replaces longer literals first', () => {
    const redact = createRedactor([
      ['/home/svc', '<home>'],
      ['/home/svc/clone', '<workspace>'],
    ]);
    expect(redact('read /home/svc/clone/src/a.ts and /home/svc/.cache')).toBe('read <workspace>/src/a.ts and <home>/.cache');
  });

  it('masks tokens and Bearer credentials', () => {
    const redact = createRedactor([]);
    expect(TOKEN).toHaveLength(47);
    expect(redact(`token ${TOKEN} end`)).toBe('token nxr_[REDACTED] end');
    expect(redact('Authorization: Bearer abc.def')).toBe('Authorization: Bearer [REDACTED]');
    expect(redact('authorization: bearer   xyz')).toBe('authorization: Bearer [REDACTED]');
  });

  it('ignores empty literals', () => {
    expect(createRedactor([['', '<x>']])('abc')).toBe('abc');
  });
});

describe('installRedactingStreams', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('redacts stderr writes (console.error target) and detach restores the stream', () => {
    const written: string[] = [];
    const originalWrite = process.stderr.write.bind(process.stderr);
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
      written.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    });
    const handle = installRedactingStreams(createRedactor([['/srv/clone', '<workspace>']]));
    process.stderr.write(`failed at /srv/clone/a.ts with ${TOKEN}\n`);
    handle.detach();
    process.stderr.write('after /srv/clone\n');
    spy.mockRestore();
    expect(written[0]).toBe('failed at <workspace>/a.ts with nxr_[REDACTED]\n');
    expect(written[1]).toBe('after /srv/clone\n');
    expect(typeof originalWrite).toBe('function');
  });
});
