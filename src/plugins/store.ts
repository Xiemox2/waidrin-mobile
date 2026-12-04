// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6 installed plugins (persisted). See manifest.ts for the format and the safety rules.

import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { getState } from "@waidrin/engine";
import { getExtras } from "../game/store";
import { expandCommand, installPlugin, type Plugin, type PluginContext, pluginPromptText } from "./manifest";

export const usePlugins = create<{ plugins: Plugin[] }>()(
  persist(() => ({ plugins: [] as Plugin[] }), { name: "waidrin-mobile-plugins", storage: createJSONStorage(() => AsyncStorage) }),
);

export function addPlugin(p: Plugin): void {
  usePlugins.setState((s) => ({ plugins: installPlugin(s.plugins, p) }));
}

export function setPluginEnabled(id: string, on: boolean, confirmedAt: number): void {
  usePlugins.setState((s) => ({ plugins: s.plugins.map((p) => (p.id === id ? { ...p, enabled: on, confirmedAt: on ? confirmedAt : 0 } : p)) }));
}

export function removePlugin(id: string): void {
  usePlugins.setState((s) => ({ plugins: s.plugins.filter((p) => p.id !== id) }));
}

export function gameContext(user = ""): PluginContext {
  try {
    const s = getState();
    return { world: s.world?.name ?? "", protagonist: s.protagonist?.name ?? "", location: s.locations[s.protagonist?.locationIndex ?? 0]?.name ?? "", turn: getExtras().turn, user };
  } catch {
    return { user };
  }
}

export const narrationPluginText = () => pluginPromptText(usePlugins.getState().plugins, "narration", gameContext());
export const chatPluginText = (user: string) => pluginPromptText(usePlugins.getState().plugins, "chat", gameContext(user));
export const expandPluginCommand = (input: string, where: "game" | "chat", user = "") => expandCommand(usePlugins.getState().plugins, input, where, gameContext(user));
