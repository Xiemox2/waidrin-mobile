// SPDX-License-Identifier: AGPL-3.0-or-later
// Installed agent tools (persisted). Tools are imported separately (file / URL /
// bundled examples); JS tools start disabled so the user reviews them first.

import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { makeId } from "../game/text";
import type { ToolManifest } from "./tools";

export interface InstalledTool {
  id: string;
  manifest: ToolManifest;
  enabled: boolean;
  /** "file:<name>", a URL, or "example:<file>". */
  source: string;
  installedAt: number;
}

export type ToolModeSetting = "auto" | "native" | "json";

export interface ToolsState {
  tools: InstalledTool[];
  /** Ask before running a tool that uses the network. */
  confirmNetwork: boolean;
  toolMode: ToolModeSetting;
  maxSteps: number;
}

export const DEFAULT_TOOLS_STATE: ToolsState = { tools: [], confirmNetwork: true, toolMode: "auto", maxSteps: 5 };

export const useTools = create<ToolsState>()(
  persist(() => ({ ...DEFAULT_TOOLS_STATE }), {
    name: "waidrin-mobile-tools",
    version: 1,
    storage: createJSONStorage(() => AsyncStorage),
    merge: (persisted, current) => ({ ...current, ...((persisted as Partial<ToolsState>) ?? {}) }),
  }),
);

/** Adds tools; a tool with the same name replaces the installed one. Pure. */
export function mergeInstalled(
  current: InstalledTool[],
  manifests: ToolManifest[],
  source: string,
  trusted = false,
  now = Date.now(),
): InstalledTool[] {
  let list = [...current];
  for (const manifest of manifests) {
    const previous = list.find((t) => t.manifest.name === manifest.name);
    const enabled = manifest.implementation.type === "js" && !trusted ? false : (previous?.enabled ?? true);
    list = list.filter((t) => t.manifest.name !== manifest.name);
    list.push({ id: previous?.id ?? makeId("t"), manifest, enabled, source, installedAt: now });
  }
  return list;
}

export function installTools(manifests: ToolManifest[], source: string, trusted = false) {
  useTools.setState((s) => ({ tools: mergeInstalled(s.tools, manifests, source, trusted) }));
}

export function setToolEnabled(id: string, enabled: boolean) {
  useTools.setState((s) => ({ tools: s.tools.map((t) => (t.id === id ? { ...t, enabled } : t)) }));
}

export function removeTool(id: string) {
  useTools.setState((s) => ({ tools: s.tools.filter((t) => t.id !== id) }));
}

export function enabledTools(): ToolManifest[] {
  return useTools
    .getState()
    .tools.filter((t) => t.enabled)
    .map((t) => t.manifest);
}
