import { constants } from 'node:fs';
import { access } from 'node:fs/promises';

import { RemoteConfigError } from './config.js';

const canAccess = (target: string, mode: number): Promise<boolean> =>
  access(target, mode).then(() => true, () => false);

/**
 * Process isolation checks (design §5.4, F-003). They reduce, but do not prove, isolation: passing probes only shows
 * that the listed paths are unreadable to this process.
 */
export async function assertProcessIsolation(opts: {
  readonly env: NodeJS.ProcessEnv;
  readonly uid: number;
  readonly workspaceRoot: string;
  readonly probes: readonly string[];
}): Promise<void> {
  if (Object.keys(opts.env).some((key) => key.startsWith('NEXUS_'))) {
    throw new RemoteConfigError('serve-remote refuses to start with NEXUS_* environment variables set');
  }
  // LanceDB's native logger writes to fd 2 directly (bypassing the redacting streams) and is configured when the
  // native module loads, so it can only be disabled by the deployment environment.
  if (opts.env.LANCEDB_LOG !== 'off') {
    throw new RemoteConfigError('serve-remote refuses to start unless LANCEDB_LOG=off (native logs bypass redaction)');
  }
  if (opts.uid === 0) throw new RemoteConfigError('serve-remote refuses to run as root (UID 0)');
  if (await canAccess(opts.workspaceRoot, constants.W_OK)) {
    throw new RemoteConfigError('serve-remote refuses to start: the workspace clone is writable by the service user');
  }
  for (const [index, probe] of opts.probes.entries()) {
    if (await canAccess(probe, constants.R_OK)) {
      throw new RemoteConfigError(`serve-remote refuses to start: a forbidden path probe (forbiddenPathProbes entry ${String(index)}) is readable`);
    }
  }
}
