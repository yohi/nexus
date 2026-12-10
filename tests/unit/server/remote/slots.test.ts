import { describe, expect, it } from 'vitest';

import { createSlotGate, currentSlot, runWithSlot, type Slot } from '../../../../src/server/remote/slots.js';

const asSlot = (value: Slot | string): Slot => {
  if (typeof value === 'string') throw new Error(`expected a slot, got ${value}`);
  return value;
};

describe('SlotGate', () => {
  it('global and principal caps', () => {
    const gate = createSlotGate({ maxConcurrentRequests: 3, perPrincipalConcurrency: 2 });
    const a1 = asSlot(gate.acquire('a'));
    asSlot(gate.acquire('a'));
    expect(gate.acquire('a')).toBe('principal_full');
    asSlot(gate.acquire('b'));
    expect(gate.acquire('c')).toBe('global_full');
    a1.release();
    expect(typeof gate.acquire('c')).toBe('object');
  });

  it('slot is freed only after all retains are released', () => {
    const gate = createSlotGate({ maxConcurrentRequests: 5, perPrincipalConcurrency: 1 });
    const slot = asSlot(gate.acquire('a'));
    slot.retain();
    slot.release();
    expect(gate.acquire('a')).toBe('principal_full');
    slot.release();
    expect(typeof gate.acquire('a')).toBe('object');
  });

  it('extra releases do not free other slots', () => {
    const gate = createSlotGate({ maxConcurrentRequests: 5, perPrincipalConcurrency: 2 });
    const first = asSlot(gate.acquire('a'));
    asSlot(gate.acquire('a'));
    first.release();
    first.release();
    first.release();
    asSlot(gate.acquire('a'));
    expect(gate.acquire('a')).toBe('principal_full');
  });

  it('currentSlot is visible inside runWithSlot across awaits', async () => {
    const gate = createSlotGate({ maxConcurrentRequests: 1, perPrincipalConcurrency: 1 });
    const slot = asSlot(gate.acquire('a'));
    expect(currentSlot()).toBeUndefined();
    const seen = await runWithSlot(slot, async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return currentSlot();
    });
    expect(seen).toBe(slot);
  });
});
