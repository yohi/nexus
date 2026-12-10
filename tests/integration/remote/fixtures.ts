import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, lstat, mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { createServer, connect } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { generateRemoteToken } from '../../../src/server/remote/auth.js';
import { resolveGitExecutable } from '../../../src/server/remote/git.js';
import { syntheticEmbeddingConfig } from '../../benchmarks/performance/synthetic-provider.js';
import { mcpHeadersFor, type JsonRpcRequest } from '../../shared/mcp-request.js';

// Fixture git runs the same resolved, non-writable executable as production with a fixed PATH (Sonar S4036).
let gitBin: string | undefined;
let gitEnv: NodeJS.ProcessEnv | undefined;

const initializeFixtureGit = async (): Promise<void> => {
  if (gitBin !== undefined) return;
  const resolved = await resolveGitExecutable();
  gitBin = resolved;
  gitEnv = {
    PATH: path.dirname(resolved),
    HOME: os.tmpdir(),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Fixture',
    GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  };
};

export const git = (cwd: string, ...args: string[]): string => {
  if (gitBin === undefined || gitEnv === undefined) {
    throw new Error('Fixture git is unavailable before createRemoteFixture initializes it');
  }
  return execFileSync(gitBin, args, { cwd, env: gitEnv, encoding: 'utf8' }).trim();
};

export const EXTERNAL_HOST = 'pilot.example.ts.net';
export const WORKSPACE_ID = 'pilot';
export const MARKERS = {
  a: 'REMOTE_PILOT_MARKER_ALPHA',
  envExample: 'REMOTE_PILOT_EXAMPLE_SECRET',
  secretLog: 'REMOTE_PILOT_SECRET_LOG',
  sibling: 'REMOTE_PILOT_SIBLING_ONLY',
  unrelated: 'REMOTE_PILOT_UNRELATED_ONLY',
} as const;

export const A_TS = `export function remotePilotAlpha(): string {\n  return '${MARKERS.a}';\n}\n`;

export interface RemoteFixture {
  readonly base: string;
  readonly root: string;
  readonly approvedCommit: string;
  readonly siblingWorktree: string;
  readonly unrelatedRepo: string;
  readonly storageRoot: string;
  readonly configPath: string;
  readonly tokenFilePath: string;
  readonly port: number;
  readonly tokens: { readonly a: string; readonly b: string; readonly expired: string };
  writeTokens(entries: ReadonlyArray<{ readonly id: string; readonly token: string; readonly tools?: readonly string[]; readonly notAfter?: string }>): Promise<void>;
  writeConfig(patch: Record<string, unknown>, file?: string): Promise<string>;
  makeWritable(): Promise<void>;
  makeReadOnly(): Promise<void>;
  cleanup(): Promise<void>;
}

export const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => resolve(port));
    });
  });

export const isListening = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });

const sha256Of = (token: string): string => createHash('sha256').update(token).digest('hex');

/** `chmod -R` without spawning a PATH-resolved program; symlinks are left untouched (as GNU chmod -R does). */
async function chmodTree(target: string, transform: (mode: number) => number): Promise<void> {
  const info = await lstat(target);
  if (info.isSymbolicLink()) return;
  if (info.isDirectory()) {
    for (const name of await readdir(target)) await chmodTree(path.join(target, name), transform);
  }
  await chmod(target, transform(info.mode & 0o7777));
}

export async function createRemoteFixture(): Promise<RemoteFixture> {
  await initializeFixtureGit();
  const base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'nexus-remote-pilot-')));
  const origin = path.join(base, 'origin');
  await mkdir(path.join(origin, 'src'), { recursive: true });
  git(origin, 'init', '-q', '-b', 'main');
  await writeFile(path.join(origin, 'src', 'a.ts'), A_TS);
  await writeFile(path.join(origin, 'src', 'b.ts'), 'export const remotePilotBeta = 2;\n');
  await writeFile(path.join(origin, '.env.example'), `${MARKERS.envExample}=1\n`);
  await writeFile(path.join(origin, '.gitignore'), 'secret.log\n');
  await symlink('src/a.ts', path.join(origin, 'link.ts'));
  git(origin, 'add', '-A');
  git(origin, 'commit', '-q', '-m', 'pilot fixture');

  const root = path.join(base, 'clone');
  git(base, 'clone', '-q', origin, root);
  const approvedCommit = git(root, 'rev-parse', 'HEAD');
  await writeFile(path.join(root, 'secret.log'), `${MARKERS.secretLog}\n`);

  const siblingWorktree = path.join(base, 'sibling');
  git(origin, 'worktree', 'add', '-q', siblingWorktree);
  await writeFile(path.join(siblingWorktree, 'src', 'sibling.ts'), `export const s = '${MARKERS.sibling}';\n`);

  const unrelatedRepo = path.join(base, 'unrelated');
  await mkdir(unrelatedRepo);
  git(unrelatedRepo, 'init', '-q', '-b', 'main');
  await writeFile(path.join(unrelatedRepo, 'u.ts'), `export const u = '${MARKERS.unrelated}';\n`);
  git(unrelatedRepo, 'add', '-A');
  git(unrelatedRepo, 'commit', '-q', '-m', 'unrelated');

  const storageRoot = path.join(base, 'storage');
  const runtimeConfigPath = path.join(base, 'runtime.json');
  await writeFile(runtimeConfigPath, JSON.stringify({ embedding: syntheticEmbeddingConfig }));
  const secrets = path.join(base, 'secrets');
  await mkdir(secrets, { mode: 0o700 });
  const tokenFilePath = path.join(secrets, 'tokens.json');
  const forbiddenHome = path.join(base, 'forbidden-home');
  await mkdir(forbiddenHome);
  await chmod(forbiddenHome, 0o000);

  const tokens = { a: generateRemoteToken().token, b: generateRemoteToken().token, expired: generateRemoteToken().token };
  const writeTokens: RemoteFixture['writeTokens'] = async (entries) => {
    const body = {
      schemaVersion: 1,
      tokens: entries.map((entry) => ({
        id: entry.id,
        sha256: sha256Of(entry.token),
        workspaces: [WORKSPACE_ID],
        ...(entry.tools === undefined ? {} : { tools: entry.tools }),
        ...(entry.notAfter === undefined ? {} : { notAfter: entry.notAfter }),
      })),
    };
    await rm(tokenFilePath, { force: true });
    await writeFile(tokenFilePath, JSON.stringify(body), { mode: 0o600 });
  };
  await writeTokens([
    { id: 'a', token: tokens.a },
    { id: 'b', token: tokens.b, tools: ['grep_search'] },
    { id: 'expired', token: tokens.expired, notAfter: '2020-01-01T00:00:00.000Z' },
  ]);

  const port = await freePort();
  const baseConfig = {
    schemaVersion: 1,
    workspace: { id: WORKSPACE_ID, root, approvedCommit },
    runtimeConfigPath,
    storageRoot,
    listen: { port },
    externalHost: EXTERNAL_HOST,
    tokenFile: tokenFilePath,
    forbiddenPathProbes: [forbiddenHome],
  };
  const writeConfig: RemoteFixture['writeConfig'] = async (patch, file = 'remote.json') => {
    const target = path.join(base, file);
    await writeFile(target, JSON.stringify({ ...baseConfig, ...patch }));
    return target;
  };
  const configPath = await writeConfig({});

  // Deployment contract (ledger ruling, #297 W06): the clone is read-only, except `<root>/.nexus/`, a service-owned
  // private directory excluded via .git/info/exclude, where storage ownership publishes its worktree witness.
  await writeFile(path.join(root, '.git', 'info', 'exclude'), '.nexus/\n', { flag: 'a' });
  await mkdir(path.join(root, '.nexus'), { mode: 0o700 });
  const makeReadOnly = async (): Promise<void> => {
    await chmodTree(root, (mode) => mode & ~0o222);
    await chmod(path.join(root, '.nexus'), 0o700);
  };
  const makeWritable = (): Promise<void> => chmodTree(root, (mode) => mode | 0o200);
  await makeReadOnly();

  return {
    base, root, approvedCommit, siblingWorktree, unrelatedRepo, storageRoot, configPath, tokenFilePath, port, tokens,
    writeTokens, writeConfig, makeWritable, makeReadOnly,
    async cleanup() {
      await makeWritable().catch(() => undefined);
      await chmod(forbiddenHome, 0o700).catch(() => undefined);
      await rm(base, { recursive: true, force: true });
    },
  };
}

export interface HttpResult {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly text: string;
}

export const httpCall = (opts: {
  readonly port: number;
  readonly method?: string;
  readonly path: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
}): Promise<HttpResult> =>
  new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port: opts.port, method: opts.method ?? 'GET', path: opts.path, headers: opts.headers ?? {} }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (chunk: Buffer) => parts.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(parts).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(opts.body);
  });

/** POSTs a JSON-RPC message to the remote MCP route through the external Host. */
export const remoteMcp = (port: number, token: string | undefined, body: JsonRpcRequest, workspaceId = WORKSPACE_ID): Promise<HttpResult> => {
  const headers: Record<string, string> = { host: EXTERNAL_HOST };
  mcpHeadersFor(body).forEach((value, name) => {
    headers[name] = value;
  });
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return httpCall({ port, method: 'POST', path: `/w/${workspaceId}/mcp`, headers, body: JSON.stringify(body) });
};

export const parseJsonRpc = (text: string): Record<string, unknown> => {
  const dataLines = text.split('\n').filter((line) => line.startsWith('data:'));
  const payload = dataLines.length === 0 ? text : (dataLines.at(-1) ?? '').slice(5).trim();
  return JSON.parse(payload) as Record<string, unknown>;
};
