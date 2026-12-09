// Nexus #300: runtime construction of the opt-in shared embedding tier. Disabled → no filesystem access at all.
import { DEFAULT_SHARED_EMBEDDING_CACHE } from '../../config/shared-embedding-defaults.js';
import type { SharedEmbeddingHooks } from '../../observability/types.js';
import { resolveSharedCacheLocation } from '../../storage/shared-embedding/location.js';
import { createSharedEmbeddingTier, type SharedEmbeddingTier, type SharedTierState } from '../../storage/shared-embedding/tier.js';
import type { Config } from '../../types/index.js';
import { defaultCoordinationRoot } from '../storage-ownership/claims.js';

/** `index_status` exposure (D-4): the state enum and reason code only — never a path. */
export interface SharedEmbeddingStatus { readonly state: SharedTierState['kind']; readonly reason?: string }

export function sharedEmbeddingStatusOf(tier: SharedEmbeddingTier): SharedEmbeddingStatus {
  const state = tier.state();
  return 'reason' in state ? { state: state.kind, reason: state.reason } : { state: state.kind };
}

export async function createRuntimeSharedEmbeddingTier(config: Config, hooks: SharedEmbeddingHooks,
  log: (message: string) => void, env: NodeJS.ProcessEnv = process.env): Promise<SharedEmbeddingTier> {
  const shared = config.embeddingCache?.shared ?? DEFAULT_SHARED_EMBEDDING_CACHE;
  const limits = { maxBytes: shared.maxBytes, maxUnusedDays: shared.maxUnusedDays };
  if (!shared.enabled) return createSharedEmbeddingTier({ location: 'disabled', limits, hooks, log });
  let coordinationRoot: string | undefined;
  try { coordinationRoot = await defaultCoordinationRoot(); } catch { coordinationRoot = undefined; }
  const location = coordinationRoot === undefined
    ? { status: 'inactive' as const, reason: 'insecure_path' as const }
    : await resolveSharedCacheLocation({ config: shared, projectRoot: config.projectRoot, storage: config.storage, coordinationRoot, env });
  return createSharedEmbeddingTier({ location, limits, hooks, log });
}
