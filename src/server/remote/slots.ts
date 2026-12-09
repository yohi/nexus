import { AsyncLocalStorage } from 'node:async_hooks';

import type { RemoteLimits } from './types.js';

/**
 * A concurrency slot. It is ref-counted so the listener and an abandoned (timed-out) base handler can both hold it:
 * the slot frees only when the last holder releases (design §6.6 timeout semantics).
 */
export interface Slot {
  retain(): void;
  release(): void;
}

export interface SlotGate {
  acquire(principalId: string): Slot | 'global_full' | 'principal_full';
}

export function createSlotGate(
  limits: Pick<RemoteLimits, 'maxConcurrentRequests' | 'perPrincipalConcurrency'>,
): SlotGate {
  let active = 0;
  const perPrincipal = new Map<string, number>();
  return {
    acquire(principalId) {
      if (active >= limits.maxConcurrentRequests) return 'global_full';
      const current = perPrincipal.get(principalId) ?? 0;
      if (current >= limits.perPrincipalConcurrency) return 'principal_full';
      active += 1;
      perPrincipal.set(principalId, current + 1);
      let holders = 1;
      return {
        retain() {
          if (holders > 0) holders += 1;
        },
        release() {
          if (holders === 0) return;
          holders -= 1;
          if (holders > 0) return;
          active -= 1;
          const remaining = (perPrincipal.get(principalId) ?? 1) - 1;
          if (remaining <= 0) perPrincipal.delete(principalId);
          else perPrincipal.set(principalId, remaining);
        },
      };
    },
  };
}

const slotStorage = new AsyncLocalStorage<Slot>();

export function runWithSlot<T>(slot: Slot, work: () => T): T {
  return slotStorage.run(slot, work);
}

export function currentSlot(): Slot | undefined {
  return slotStorage.getStore();
}
