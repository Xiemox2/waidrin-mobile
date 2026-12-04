// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.7.0: tiny shared flags for the engine manager (kept free of native imports).
let loaded = false;
let smoke: Promise<unknown> = Promise.resolve();

/** Called once llama.rn's native code is loaded in this process. */
export function markEngineLoaded() {
  loaded = true;
}
export function engineLoadedThisSession() {
  return loaded;
}
/** The startup smoke test; anything that loads llama.rn waits for it first. */
export function setSmokePromise(p: Promise<unknown>) {
  smoke = p.catch(() => undefined);
}
export function smokeTestDone(): Promise<unknown> {
  return smoke;
}
