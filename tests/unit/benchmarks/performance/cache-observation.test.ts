import { describe, expect, it } from 'vitest';
import type { RuntimeEvent } from '../../../../src/observability/runtime-observer.js';
import { cacheAccountingFailures } from '../../../benchmarks/performance/cache-accounting.js';
import { getObservationContext } from '../../../../src/observability/runtime-observer.js';
import { observeRuntimeWork } from '../../../../src/observability/runtime-work.js';
import { OutcomeCollector } from '../../../benchmarks/performance/outcomes.js';

type ProcessEventIdentity = {
  readonly context: NonNullable<ReturnType<typeof getObservationContext>>;
  readonly workId: string;
  readonly time: number;
};

async function collectProcessOutcome(
  record: (collector: OutcomeCollector, identity: ProcessEventIdentity) => void,
) {
  const collector = new OutcomeCollector();
  await collector.run('request', () => observeRuntimeWork(collector, 'process_events', () => {
    const context = getObservationContext();
    if (context?.workId === undefined) throw new Error('work context required');
    record(collector, { context, workId: context.workId, time: 1 });
    return Promise.resolve();
  }));
  return collector.seal('request');
}

describe('provider accounting admission', () => {
  it('rejects missing provider batch completion even when indexing work fulfilled', async () => {
    const outcome = await collectProcessOutcome((collector, identity) => {
      const input = { origin: 'legacy' as const, keyDigest: 'a'.repeat(64) };
      collector.onEvent({ ...identity, kind: 'cache_lookup', outcome: 'miss', input });
      collector.onEvent({ ...identity, kind: 'embedding_batch_submitted', batchId: 'batch', entries: [input] });
    });
    expect(outcome.failures).toContain('missing_embedding_outcome');
  });

  it('rejects lookup and provider occurrence disagreement', async () => {
    const outcome = await collectProcessOutcome((collector, identity) => {
      const input = { origin: 'structured' as const, keyDigest: 'b'.repeat(64) };
      collector.onEvent({ ...identity, kind: 'embedding_batch_submitted', batchId: 'batch', entries: [input] });
      collector.onEvent({ ...identity, kind: 'embedding_batch_finished', batchId: 'batch', outcome: 'fulfilled' });
    });
    expect(outcome.failures).toContain('cache_accounting_mismatch');
  });

  it('rejects cache misses when no provider inputs were submitted', async () => {
    const outcome = await collectProcessOutcome((collector, identity) => {
      collector.onEvent({ ...identity, kind: 'cache_lookup', outcome: 'miss',
        input: { origin: 'legacy', keyDigest: 'a'.repeat(64) } });
    });
    expect(outcome.failures).toContain('cache_accounting_mismatch');
  });

  it('accepts deduplicated provider inputs for same-key misses', async () => {
    const outcome = await collectProcessOutcome((collector, identity) => {
      const input = { origin: 'legacy' as const, keyDigest: 'a'.repeat(64) };
      collector.onEvent({ ...identity, kind: 'cache_lookup', outcome: 'miss', input });
      collector.onEvent({ ...identity, kind: 'cache_lookup', outcome: 'miss', input });
      collector.onEvent({ ...identity, kind: 'embedding_batch_submitted', batchId: 'batch', entries: [input] });
      collector.onEvent({ ...identity, kind: 'embedding_batch_finished', batchId: 'batch', outcome: 'fulfilled' });
    });
    expect(outcome.status).toBe('valid');
  });

  it('rejects partial keyed input loss even when indexing work fulfilled', async () => {
    const outcome = await collectProcessOutcome((collector, identity) => {
      const a = { origin: 'legacy' as const, keyDigest: 'a'.repeat(64) };
      const b = { origin: 'structured' as const, keyDigest: 'b'.repeat(64) };
      for (const input of [a, a, b]) collector.onEvent({ ...identity, kind: 'cache_lookup', outcome: 'miss', input });
      collector.onEvent({ ...identity, kind: 'embedding_batch_submitted', batchId: 'batch', entries: [a] });
      collector.onEvent({ ...identity, kind: 'embedding_batch_finished', batchId: 'batch', outcome: 'fulfilled' });
    });
    expect(outcome.failures).toContain('cache_accounting_mismatch');
  });

  it('waits for an in-flight provider batch before deciding whether its terminal evidence is missing', async () => {
    const collector = new OutcomeCollector();
    await collector.run('request', async () => {
      let finish = () => {};
      const work = observeRuntimeWork(collector, 'process_events', () => new Promise<void>((resolve) => {
        const context = getObservationContext();
        if (context?.workId === undefined) throw new Error('work context required');
        const identity = { context, workId: context.workId, time: 1 };
        const input = { origin: 'legacy' as const, keyDigest: 'a'.repeat(64) };
        collector.onEvent({ ...identity, kind: 'cache_lookup', outcome: 'miss', input });
        collector.onEvent({ ...identity, kind: 'embedding_batch_submitted', batchId: 'batch', entries: [input] });
        finish = () => {
          collector.onEvent({ ...identity, kind: 'embedding_batch_finished', batchId: 'batch', outcome: 'fulfilled' });
          resolve();
        };
      }));
      const sealed = collector.seal('request');
      queueMicrotask(finish);
      await work;
      expect((await sealed).status).toBe('valid');
    });
  });
});

describe('per-work cache accounting bounds', () => {
  const a = 'a'.repeat(64);
  const b = 'b'.repeat(64);
  const c = 'c'.repeat(64);
  function batch(workId: string, batchId: string, misses: readonly (string | undefined)[],
    inputs: readonly (string | undefined)[]): RuntimeEvent[] {
    const identity = { workId, time: 1 };
    return [
      ...misses.map((keyDigest, index): RuntimeEvent => ({
        ...identity, kind: 'cache_lookup', outcome: 'miss',
        input: { origin: index % 2 === 0 ? 'legacy' : 'structured', keyDigest },
      })),
      { ...identity, kind: 'embedding_batch_submitted', batchId,
        entries: inputs.map((keyDigest) => ({ origin: 'legacy', keyDigest })) },
      { ...identity, kind: 'embedding_batch_finished', batchId, outcome: 'fulfilled' },
    ];
  }

  it.each([
    { name: 'distinct key omitted', misses: [a, a, b], inputs: [a], valid: false },
    { name: 'unmatched key substituted', misses: [a, b], inputs: [a, c], valid: false },
    { name: 'excess input for one key', misses: [a, b, b], inputs: [a, a, b], valid: false },
    { name: 'keyless input omitted', misses: [a, undefined, undefined], inputs: [a, undefined], valid: false },
    { name: 'keyless input added', misses: [a, a], inputs: [a, undefined], valid: false },
    { name: 'mixed keyed and keyless inputs retained', misses: [a, a, undefined, undefined],
      inputs: [a, undefined, undefined], valid: true },
    { name: 'same key across origins deduplicated', misses: [a, a, b], inputs: [a, b], valid: true },
  ])('$name', ({ misses, inputs, valid }) => {
    const failures = cacheAccountingFailures(batch('work', 'batch', misses, inputs));
    if (valid) expect(failures).toEqual([]);
    else expect(failures).toContain('cache_accounting_mismatch');
  });

  it('accepts repeated keys in separate batches of one work', () => {
    expect(cacheAccountingFailures([
      ...batch('work', 'first', [a, a], [a]),
      ...batch('work', 'second', [a], [a]),
    ])).toEqual([]);
  });

  it('does not let an input in one work compensate for a missing key in another work', () => {
    expect(cacheAccountingFailures([
      ...batch('first-work', 'first', [a, b], [a]),
      ...batch('second-work', 'second', [a], [a, b]),
    ])).toContain('cache_accounting_mismatch');
  });
});
