import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fs = vi.hoisted(() => ({ readFile: vi.fn(), readdir: vi.fn(), readlink: vi.fn() }));
vi.mock('node:fs/promises', () => fs);
import { isLocalOllamaService } from '../../../src/autotune/local-service.js';

describe('local service proof', () => {
  afterEach(() => vi.unstubAllGlobals());

  beforeEach(() => {
    vi.resetAllMocks();
    fs.readFile.mockResolvedValue('header\n  0: 0100007F:2CAA 00000000:0000 0A 00000000:00000000 00:00000000 00000000 1000 0 12345\n');
    fs.readdir.mockImplementation(async (path: string) => path === '/proc' ? ['12'] : ['3']);
    fs.readlink.mockImplementation(async (path: string) => path.endsWith('/exe') ? '/usr/bin/ollama' : 'socket:[12345]');
  });

  it('accepts only an Ollama executable owning the listener', async () => {
    vi.stubGlobal('process', { ...process, platform: 'linux' });
    expect(await isLocalOllamaService('http://127.0.0.1:11434', Date.now() + 5000)).toBe(true);
    fs.readlink.mockImplementation(async (path: string) => path.endsWith('/exe') ? '/usr/bin/proxy' : 'socket:[12345]');
    expect(await isLocalOllamaService('http://127.0.0.1:11434', Date.now() + 5000)).toBe(false);
  });

  it('fails closed on unreadable process information and deadline expiry', async () => {
    vi.stubGlobal('process', { ...process, platform: 'linux' });
    fs.readFile.mockRejectedValue(new Error('denied'));
    expect(await isLocalOllamaService('http://127.0.0.1:11434', Date.now() + 5000)).toBe(false);
  });

  it('returns false when the deadline is already expired', async () => {
    vi.stubGlobal('process', { ...process, platform: 'linux' });
    expect(await isLocalOllamaService('http://127.0.0.1:11434', 0)).toBe(false);
    expect(fs.readFile).toHaveBeenCalledWith('/proc/net/tcp', 'utf8');
    expect(fs.readdir).toHaveBeenCalledWith('/proc');
  });
});
