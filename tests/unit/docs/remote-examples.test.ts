import { chmod, copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadRemoteConfig } from '../../../src/server/remote/config.js';
import { loadTokenFile } from '../../../src/server/remote/token-file.js';

const DOCS = path.resolve(import.meta.dirname, '../../../docs/remote');
const CONFIG_EXAMPLE = path.join(DOCS, 'remote-config.example.json');
const TOKEN_EXAMPLE = path.join(DOCS, 'token-file.example.json');
const CONTRACT = path.join(DOCS, 'eternal-integration-contract.md');

let base: string;

beforeEach(async () => {
  base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'nexus-remote-docs-')));
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('remote examples validate', () => {
  it('the config example passes loadRemoteConfig after substituting the documented placeholders', async () => {
    const raw = await readFile(CONFIG_EXAMPLE, 'utf8');
    expect(raw).toContain('__BASE__');
    expect(raw).toContain('__APPROVED_COMMIT__');
    await mkdir(path.join(base, 'clone'));
    const target = path.join(base, 'remote.json');
    await writeFile(target, raw.replaceAll('__BASE__', base).replaceAll('__APPROVED_COMMIT__', 'a'.repeat(40)));
    const config = await loadRemoteConfig(target);
    expect(config.workspace.root).toBe(path.join(base, 'clone'));
    expect(config.workspace.contentScope).toBe('committed');
    expect(config.storageRoot).toBe(path.join(base, 'storage'));
  });

  it('the token example passes loadTokenFile on a private 0600 copy and contains only a dummy hash', async () => {
    const raw = await readFile(TOKEN_EXAMPLE, 'utf8');
    expect(raw).not.toMatch(/nxr_/);
    const secrets = path.join(base, 'secrets');
    await mkdir(secrets, { mode: 0o700 });
    const copy = path.join(secrets, 'tokens.json');
    await copyFile(TOKEN_EXAMPLE, copy);
    await chmod(copy, 0o600);
    const entries = await loadTokenFile(copy, { workspaceIds: new Set(['markview']), uid: process.getuid?.() ?? 0 });
    expect(entries.length).toBeGreaterThan(0);
  });

  it('the contract documents the pilot operating rules', async () => {
    const text = await readFile(CONTRACT, 'utf8');
    for (const phrase of [
      'nexus serve-remote --config',
      '--generate-token',
      'NEXUS_',
      'remote-binding.json',
      'LANCEDB_LOG=off',
      'git cat-file --batch',
      '.git/info/exclude',
      'SOURCE_CHANGED',
      'INDEX_MISMATCH',
      'tailscale serve',
      'Funnel',
      '401',
      'indexer.log',
      'metrics',
      'cost',
    ]) {
      expect(text).toContain(phrase);
    }
  });
});
