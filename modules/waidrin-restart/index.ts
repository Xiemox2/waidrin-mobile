// SPDX-License-Identifier: AGPL-3.0-or-later
import { requireOptionalNativeModule } from "expo";

type RestartModule = { restart(): void };

const native = requireOptionalNativeModule<RestartModule>("WaidrinRestart");

/** True when the native restart module is in this build. */
export const canRestart = native != null;

/** Restarts the whole app process. Returns false when not available (user must reopen it). */
export function restartApp(): boolean {
  if (!native) return false;
  native.restart();
  return true;
}
