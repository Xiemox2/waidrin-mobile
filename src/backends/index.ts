// SPDX-License-Identifier: AGPL-3.0-or-later
// Hybrid architecture: the active backend is either a pure client (API / LAN)
// or embedded (on-device llama.cpp). All implement Waidrin's `Backend` interface
// and are registered into the engine state, as upstream Waidrin plugins do.

import { type Backend, getState } from "@waidrin/engine";
import { resolveLanguage } from "../i18n";
import { getSettings } from "../settings/store";
import { getRuntime } from "./device/registry";
import type { OnDeviceBackend } from "./device/types";
import { createHttpBackend } from "./http";

const apiBackend = createHttpBackend("api");
const lanBackend = createHttpBackend("lan");
let deviceBackend: OnDeviceBackend | null = null;
let deviceRuntimeId = "";

export function getDeviceBackend(): OnDeviceBackend {
  const runtimeId = getSettings().device.runtime;
  if (!deviceBackend || deviceRuntimeId !== runtimeId) {
    deviceBackend?.unload().catch(() => undefined);
    deviceBackend = getRuntime(runtimeId).createBackend(() => getSettings().device);
    deviceRuntimeId = runtimeId;
  }
  return deviceBackend;
}

/** Registers the backend selected in settings into the Waidrin engine. */
export function activateBackend(): void {
  const s = getSettings();
  let backend: Backend;
  let contextLength: number;
  let maxTokens: number;

  if (s.activeBackend === "device") {
    backend = getDeviceBackend();
    contextLength = s.device.contextLength;
    maxTokens = s.device.maxTokens;
  } else {
    backend = s.activeBackend === "api" ? apiBackend : lanBackend;
    const config = s.activeBackend === "api" ? s.api : s.lan;
    contextLength = config.contextLength;
    maxTokens = config.maxTokens;
  }

  getState().set((state) => {
    state.backends = { active: backend };
    state.activeBackend = "active";
    state.contextLength = contextLength;
    // Waidrin budgets the prompt with `inputLength`; leave room for the answer.
    state.inputLength = Math.max(2048, contextLength - maxTokens);
    state.language = resolveLanguage(s.storyLanguage);
  });
}
