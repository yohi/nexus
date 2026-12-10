import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { loadConfig } from '../../../src/config/index.js';

describe('loadConfig configFilePath', () => {
  const dirs: string[] = [];
  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  const setup = async (): Promise<{ root: string; external: string }> => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'nexus-cfp-root-'));
    const outside = await mkdtemp(path.join(os.tmpdir(), 'nexus-cfp-out-'));
    dirs.push(root, outside);
    await writeFile(path.join(root, '.nexus.json'), JSON.stringify({ projectName: 'a' }));
    const external = path.join(outside, 'runtime.json');
    await writeFile(external, JSON.stringify({ projectName: 'b' }));
    return { root, external };
  };

  it('uses configFilePath instead of <root>/.nexus.json', async () => {
    const { root, external } = await setup();
    const config = await loadConfig({ projectRoot: root, env: {}, configFilePath: external });
    expect(config.projectName).toBe('b');
  });

  it('without configFilePath still reads <root>/.nexus.json', async () => {
    const { root } = await setup();
    const config = await loadConfig({ projectRoot: root, env: {} });
    expect(config.projectName).toBe('a');
  });
});
