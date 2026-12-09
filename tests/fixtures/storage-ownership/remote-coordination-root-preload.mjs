// Test-only preload (Nexus #389) for real spawned `nexus serve-remote` processes. Same as
// coordination-root-preload.mjs, but removes NEXUS_TEST_COORDINATION_ROOT from the environment after reading it:
// serve-remote refuses to start while any NEXUS_* variable is present. Production code never reads the variable.
// Usage: NEXUS_TEST_COORDINATION_ROOT=<abs> node --import <this file> dist/bin/nexus.js serve-remote --config <path>
import { isAbsolute } from 'node:path';

const root = process.env.NEXUS_TEST_COORDINATION_ROOT;
if (typeof root !== 'string' || !isAbsolute(root)) {
  throw new Error('remote-coordination-root-preload: NEXUS_TEST_COORDINATION_ROOT must be an absolute path');
}
delete process.env.NEXUS_TEST_COORDINATION_ROOT;
globalThis[Symbol.for('nexus.storageOwnership.testCoordinationRoot')] = root;
