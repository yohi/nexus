// Nexus #300: shared embedding cache defaults. Kept out of `src/config/index.ts` so the package's public export set
// stays unchanged.
import type { SharedEmbeddingCacheConfig } from '../types/index.js';

export const MIN_SHARED_EMBEDDING_CACHE_BYTES = 67_108_864;
export const DEFAULT_SHARED_EMBEDDING_CACHE: Readonly<SharedEmbeddingCacheConfig> = Object.freeze({
  enabled: false, directory: null, maxBytes: 2_147_483_648, maxUnusedDays: 90,
});
