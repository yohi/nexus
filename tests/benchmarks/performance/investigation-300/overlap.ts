// Nexus #300 investigation (M1): offline compatible-key overlap between sibling fixture variants.
// Uses fixture recipe descriptions only; no files are written and no runtime is started.
import { createEmbeddingCacheIdentity } from '../../../../src/indexer/embedding-cache-identity.js';
import type { EmbeddingConfig } from '../../../../src/types/index.js';
import type { FixtureFile, Profile } from '../contracts.js';
import { describeRecipe } from '../fixture-recipe.js';
import { profiles } from '../profiles.js';

export type ChangeLevel =
  | Readonly<{ kind: 'none' }>
  | Readonly<{ kind: 'increment' }>
  | Readonly<{ kind: 'ratio'; ratio: number }>;

export const changeLevels: readonly ChangeLevel[] = Object.freeze([
  { kind: 'none' }, { kind: 'increment' }, { kind: 'ratio', ratio: 0.1 }, { kind: 'ratio', ratio: 0.3 },
]);

export function changeLevelId(level: ChangeLevel): string {
  switch (level.kind) {
    case 'none': return 'same_commit';
    case 'increment': return 'increment_1m1a1d';
    case 'ratio': return `modified_${Math.round(level.ratio * 100)}pct`;
  }
}

/** Evenly spaced, deterministic selection of `round(fileCount * ratio)` indices, rotated by `offset`. */
export function selectModifiedIndices(fileCount: number, ratio: number, offset = 0): ReadonlySet<number> {
  if (!Number.isInteger(fileCount) || fileCount <= 0) throw new RangeError('invalid_file_count');
  if (!(ratio >= 0 && ratio <= 1)) throw new RangeError('invalid_ratio');
  const count = Math.round(fileCount * ratio);
  const selected = new Set<number>();
  for (let position = 0; position < count; position += 1) {
    selected.add((Math.floor(position * fileCount / count) + offset) % fileCount);
  }
  return selected;
}

/** Recipe plan for a variant: which indices exist and which use the modified variant. */
export interface VariantPlan { readonly indices: readonly number[]; readonly modified: ReadonlySet<number> }

export function variantPlan(fileCount: number, level: ChangeLevel, offset = 0): VariantPlan {
  const all = Array.from({ length: fileCount }, (_, index) => index);
  switch (level.kind) {
    case 'none': return { indices: all, modified: new Set() };
    case 'increment': {
      // Mirrors applyIncrement: modify the first file, add index `fileCount`, delete the last file.
      if (fileCount < 2) throw new RangeError('fixture_too_small');
      return { indices: [...all.slice(0, -1), fileCount], modified: new Set([0]) };
    }
    case 'ratio': return { indices: all, modified: selectModifiedIndices(fileCount, level.ratio, offset) };
  }
}

export function fileKeys(files: Iterable<FixtureFile>, config: Readonly<EmbeddingConfig>): Set<string> {
  const identity = createEmbeddingCacheIdentity(config);
  const keys = new Set<string>();
  for (const file of files) {
    for (const row of [...file.legacyRows, ...file.structuredRows]) keys.add(identity.keyFor(row.contentHash));
  }
  return keys;
}

/** Memoized recipe descriptions so siblings sharing an (index, variant) are described once. */
export class RecipeDescriber {
  private readonly cache = new Map<string, Promise<FixtureFile>>();
  constructor(private readonly profile: Profile, private readonly signal: AbortSignal) {}
  describe(index: number, variant: 'initial' | 'modified'): Promise<FixtureFile> {
    this.signal.throwIfAborted();
    const id = `${index}:${variant}`;
    let described = this.cache.get(id);
    if (described === undefined) {
      const { files, declarationsPerFile } = profiles[this.profile];
      described = describeRecipe(index, files, declarationsPerFile, variant);
      this.cache.set(id, described);
    }
    return described;
  }
  async keysFor(plan: VariantPlan, config: Readonly<EmbeddingConfig>): Promise<Set<string>> {
    const files: FixtureFile[] = [];
    for (const index of plan.indices) files.push(await this.describe(index, plan.modified.has(index) ? 'modified' : 'initial'));
    return fileKeys(files, config);
  }
}

export interface OverlapResult {
  readonly profile: Profile;
  readonly level: string;
  readonly sourceKeys: number;
  readonly targetKeys: number;
  readonly sharedKeys: number;
  /** O = |K_A ∩ K_B| / |K_B| */
  readonly overlap: number;
  /** M_exp = |K_B \ K_A| */
  readonly expectedUnsharedKeys: number;
  readonly unionKeys: number;
}

export function overlapOf(profile: Profile, level: string, source: ReadonlySet<string>, target: ReadonlySet<string>): OverlapResult {
  let shared = 0;
  for (const key of target) if (source.has(key)) shared += 1;
  return { profile, level, sourceKeys: source.size, targetKeys: target.size, sharedKeys: shared,
    overlap: target.size === 0 ? 0 : shared / target.size, expectedUnsharedKeys: target.size - shared,
    unionKeys: source.size + target.size - shared };
}

export interface CumulativeResult {
  readonly profile: Profile;
  readonly level: string;
  readonly worktrees: number;
  /** Σ|K_j|: unique compatible keys embedded when every worktree keeps an independent cache. */
  readonly independentKeys: number;
  /** |∪K_j|: unique compatible keys embedded once with an ideal shared cache. */
  readonly sharedUnionKeys: number;
  /** 1 − |∪K_j| / Σ|K_j| */
  readonly cumulativeReduction: number;
}

/**
 * N worktrees: worktree 0 is the base commit; worktree j ≥ 1 applies the change level with a rotated selection so
 * modified file sets do not coincide (worst case for sharing among siblings at the same level).
 */
export async function cumulativeOf(describer: RecipeDescriber, profile: Profile, level: ChangeLevel, worktrees: number,
  config: Readonly<EmbeddingConfig>): Promise<CumulativeResult> {
  const fileCount = profiles[profile].files;
  const union = new Set<string>();
  let independent = 0;
  for (let worktree = 0; worktree < worktrees; worktree += 1) {
    const plan = worktree === 0
      ? variantPlan(fileCount, { kind: 'none' })
      : variantPlan(fileCount, level, rotation(level, worktree));
    const keys = await describer.keysFor(plan, config);
    independent += keys.size;
    for (const key of keys) union.add(key);
  }
  return { profile, level: changeLevelId(level), worktrees, independentKeys: independent, sharedUnionKeys: union.size,
    cumulativeReduction: independent === 0 ? 0 : 1 - union.size / independent };
}

/** Sibling j (≥ 1) rotates the evenly spaced selection by j − 1 files. Selections may partially coincide when the
 * ratio is at least 1/(N − 1); that is reported as-is rather than forced disjoint. */
function rotation(level: ChangeLevel, worktree: number): number {
  return level.kind === 'ratio' ? worktree - 1 : 0;
}
