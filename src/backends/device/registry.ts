// SPDX-License-Identifier: AGPL-3.0-or-later
// Registry of on-device runtimes. Add new runtimes here.

import { llamaRnRuntime } from "./llamaRn";
import type { OnDeviceRuntime } from "./types";

export const runtimes: Record<string, OnDeviceRuntime> = {
  "llama.rn": llamaRnRuntime,
  // TODO(Phase 2+): e.g. "qnn": a Qualcomm QNN/Hexagon runtime, "llama.cpp-custom": a newer build.
};

export function getRuntime(id: string): OnDeviceRuntime {
  return runtimes[id] ?? llamaRnRuntime;
}
