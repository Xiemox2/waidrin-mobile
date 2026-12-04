// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5.1 gate for tools (game mode and Chat / Agent). Turning tools ON always goes through
// a warning the user must confirm (imported tools can run code and use the network, and
// every turn makes extra requests to the model); turning them OFF never asks. Pure: the
// confirmation dialog and the storage are injected.

export interface ToolsDefault {
  /** Default for new games and chats. */
  enabled: boolean;
  /** When the user last confirmed the warning for this default (0 / undefined = never). */
  confirmedAt?: number;
}

/** The default only counts if it was turned on through the warning (v0.5.0 had no warning). */
export function defaultToolsOn(s: ToolsDefault): boolean {
  return s.enabled === true && (s.confirmedAt ?? 0) > 0;
}

/** Settings loaded from disk: a default switched on without the warning is switched off. */
export function normalizeToolsDefault<T extends ToolsDefault>(s: T): T {
  return s.enabled && !(s.confirmedAt && s.confirmedAt > 0) ? { ...s, enabled: false } : s;
}

/** Tools of a game: only what was chosen for it (games from v0.5.0 or imported ones: off). */
export function gameToolsOn(flag: boolean | undefined): boolean {
  return flag === true;
}

/**
 * Applies a change of the tools switch. `next = true` asks first (`ask` shows the warning
 * and resolves to the user's choice) and only then calls `apply`; `next = false` applies
 * immediately. Returns whether the switch changed.
 */
export async function changeToolsSwitch(next: boolean, ask: () => Promise<boolean>, apply: (on: boolean, confirmedAt: number) => void | Promise<void>, now = Date.now()): Promise<boolean> {
  if (!next) {
    await apply(false, 0);
    return true;
  }
  if (!(await ask())) return false;
  await apply(true, now);
  return true;
}
