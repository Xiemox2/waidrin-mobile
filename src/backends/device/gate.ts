// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.4.1: a gate around the on-device text model so an image app on the same phone can
// use the RAM / NPU. While a hold is active no new llama.rn work starts (and so the model
// is not loaded again); holders can wait until running work has finished. Pure (no RN).

let active = 0;
let holds = 0;
let idleWaiters: (() => void)[] = [];
let freeWaiters: (() => void)[] = [];

function flush(list: (() => void)[]): (() => void)[] {
  for (const fn of list) fn();
  return [];
}

/** Waits until no hold is active, then marks one piece of work as running. Returns "done". */
export async function enterDevice(): Promise<() => void> {
  while (holds > 0) await new Promise<void>((r) => freeWaiters.push(r));
  active++;
  let left = false;
  return () => {
    if (left) return;
    left = true;
    active--;
    if (active === 0) idleWaiters = flush(idleWaiters);
  };
}

/** Blocks new work until the returned function is called. */
export function holdDevice(): () => void {
  holds++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds--;
    if (holds === 0) freeWaiters = flush(freeWaiters);
  };
}

/** Resolves when no text generation is running. */
export function waitDeviceIdle(): Promise<void> {
  if (active === 0) return Promise.resolve();
  return new Promise<void>((r) => idleWaiters.push(r));
}

export function deviceGateState(): { active: number; holds: number } {
  return { active, holds };
}
