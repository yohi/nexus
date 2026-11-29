import { describe, expect, it } from 'vitest';
import { threadCandidates, chooseThreads } from '../../../src/autotune/recommendation.js';

describe('autotune thread policy', () => {
  it('bounds candidates by the profile, constraints and Nexus maximum', () => {
    expect(threadCandidates({ logicalCpus: 24, affinityCpus: 12, quotaCpus: 8 }, 'balanced'))
      .toEqual([1, 2, 4]);
    expect(threadCandidates({ logicalCpus: 64 }, 'fast')).toEqual([1, 4, 8, 16]);
    expect(threadCandidates({ logicalCpus: 1 }, 'eco')).toEqual([1]);
  });

  it('does not guess when the logical CPU count is unavailable', () => {
    expect(threadCandidates({}, 'balanced')).toEqual([]);
  });

  it.each([
    [2, 'eco', 1], [8, 'balanced', 4], [16, 'balanced', 8],
    [24, 'fast', 16], [64, 'fast', 16],
  ] as const)('caps %s logical CPUs for %s at %s threads', (cpus, profile, maximum) => {
    expect(Math.max(...threadCandidates({ logicalCpus: cpus }, profile))).toBe(maximum);
  });

  it('chooses a lower-resource condition within five percent of the fastest', () => {
    expect(chooseThreads([
      { threads: 2, seconds: [10.4, 10.4, 10.4] },
      { threads: 4, seconds: [10, 10, 10] },
      { threads: 8, seconds: [11, 11, 11] },
    ], 8)).toMatchObject({ result: 'RECOMMENDED', threads: 2 });
  });

  it('keeps current when performance is equivalent', () => {
    expect(chooseThreads([
      { threads: 2, seconds: [10.4, 10.4, 10.4] },
      { threads: 4, seconds: [10, 10, 10] },
    ], 4)).toMatchObject({ result: 'KEEP_CURRENT', threads: 4 });
  });

  it('rejects failed, incomplete, unstable or invalid evidence', () => {
    expect(chooseThreads([
      { threads: 2, seconds: [1, 1, 100] },
      { threads: 4, seconds: [1, 1] },
      { threads: 8, seconds: [1, NaN, 1] },
    ], 4)).toEqual({ result: 'INSUFFICIENT_EVIDENCE' });
    expect(chooseThreads([{ threads: 2, seconds: [1, 1, 1] }], 4)).toEqual({ result: 'INSUFFICIENT_EVIDENCE' });
  });

  it('selects deterministically regardless of measurement order', () => {
    const a = { threads: 2, seconds: [10, 10, 10] };
    const b = { threads: 4, seconds: [10, 10, 10] };
    expect(chooseThreads([a, b], 8)).toEqual(chooseThreads([b, a], 8));
  });
});
