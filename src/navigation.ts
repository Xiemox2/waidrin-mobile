// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1: lets a screen ask App.tsx to open another panel (e.g. Chat → Tools).
// v0.7.0: Layla-style navigation — bottom tabs, hubs ("More", "Settings" categories) and panels.

import { create } from "zustand";

export const useNav = create<{ request: string | null; seq: number }>(() => ({ request: null, seq: 0 }));

export function openPanel(id: string): void {
  useNav.setState((s) => ({ request: id, seq: s.seq + 1 }));
}

export type TabId = "chats" | "characters" | "story" | "more" | "settings";

export const TABS: { id: TabId; label: string; icon: string }[] = [
  { id: "chats", label: "tabs.chats", icon: "chatbubbles" },
  { id: "characters", label: "tabs.characters", icon: "people" },
  { id: "story", label: "tabs.story", icon: "book" },
  { id: "more", label: "tabs.more", icon: "grid" },
  { id: "settings", label: "tabs.settings", icon: "settings" },
];

export type PanelId =
  | "saves"
  | "branches"
  | "style"
  | "chatMode"
  | "tools"
  | "memory"
  | "lorebook"
  | "vectors"
  | "vn"
  | "sync"
  | "plugins"
  | "multiplayer"
  | "chatMemory"
  | "cards"
  | "images"
  | "voice"
  | "debug"
  | "settings"
  | "about"
  | "set.model"
  | "set.memory"
  | "set.tools"
  | "set.appearance"
  | "set.data";

export interface PanelMeta {
  title: string; // i18n key
  icon: string; // Ionicons name
  tab: TabId; // tab highlighted while it is open
  hint?: string; // i18n key (hub subtitle)
}

export const PANELS: Record<PanelId, PanelMeta> = {
  chatMode: { title: "menu.chatMode", icon: "chatbubbles-outline", tab: "chats" },
  cards: { title: "menu.cards", icon: "people-outline", tab: "characters" },
  saves: { title: "saves.title", icon: "save-outline", tab: "more", hint: "hub.savesHint" },
  branches: { title: "menu.branches", icon: "git-branch-outline", tab: "more", hint: "hub.branchesHint" },
  style: { title: "menu.style", icon: "brush-outline", tab: "more", hint: "hub.styleHint" },
  memory: { title: "memory.title", icon: "bulb-outline", tab: "more", hint: "hub.memoryHint" },
  lorebook: { title: "lore.title", icon: "library-outline", tab: "more", hint: "hub.lorebookHint" },
  vn: { title: "menu.vn", icon: "film-outline", tab: "more", hint: "hub.vnHint" },
  multiplayer: { title: "menu.multiplayer", icon: "wifi-outline", tab: "more", hint: "hub.multiplayerHint" },
  tools: { title: "menu.tools", icon: "construct-outline", tab: "more", hint: "hub.toolsHint" },
  plugins: { title: "menu.plugins", icon: "extension-puzzle-outline", tab: "more", hint: "hub.pluginsHint" },
  chatMemory: { title: "menu.chatMemory", icon: "chatbubbles-outline", tab: "more", hint: "hub.chatMemoryHint" },
  vectors: { title: "menu.vectors", icon: "layers-outline", tab: "more", hint: "hub.vectorsHint" },
  sync: { title: "menu.sync", icon: "sync-outline", tab: "more", hint: "hub.syncHint" },
  settings: { title: "settings.title", icon: "settings-outline", tab: "settings" },
  "set.model": { title: "setcat.model", icon: "hardware-chip-outline", tab: "settings", hint: "setcat.modelHint" },
  "set.memory": { title: "setcat.memory", icon: "bulb-outline", tab: "settings", hint: "setcat.memoryHint" },
  images: { title: "menu.images", icon: "image-outline", tab: "settings", hint: "setcat.imagesHint" },
  voice: { title: "menu.voice", icon: "mic-outline", tab: "settings", hint: "setcat.voiceHint" },
  "set.tools": { title: "setcat.tools", icon: "construct-outline", tab: "settings", hint: "setcat.toolsHint" },
  "set.appearance": { title: "setcat.appearance", icon: "color-palette-outline", tab: "settings", hint: "setcat.appearanceHint" },
  "set.data": { title: "setcat.data", icon: "save-outline", tab: "settings", hint: "setcat.dataHint" },
  debug: { title: "menu.debug", icon: "bug-outline", tab: "settings", hint: "setcat.debugHint" },
  about: { title: "about.title", icon: "information-circle-outline", tab: "settings", hint: "setcat.aboutHint" },
};

/** Entries of the "More" hub, grouped. */
export const MORE_GROUPS: { title: string; items: PanelId[] }[] = [
  { title: "hub.groupStory", items: ["saves", "branches", "style", "memory", "lorebook", "vn", "multiplayer"] },
  { title: "hub.groupAgent", items: ["tools", "plugins", "chatMemory", "vectors"] },
  { title: "hub.groupDevice", items: ["sync"] },
];

/** Settings categories (Layla-style list with icons). "vn" holds the avatar settings. */
export const SETTINGS_CATEGORIES: { id: PanelId; title?: string; icon?: string; hint?: string }[] = [
  { id: "set.model" },
  { id: "set.memory" },
  { id: "images" },
  { id: "voice" },
  { id: "vn", title: "setcat.avatar", icon: "happy-outline", hint: "setcat.avatarHint" },
  { id: "set.tools" },
  { id: "set.appearance" },
  { id: "set.data" },
  { id: "debug", title: "setcat.advanced" },
  { id: "about" },
];

export const isPanelId = (id: string | null | undefined): id is PanelId => !!id && id in PANELS;

/** Every panel must be reachable from a tab or a hub (checked by the tests). */
export function reachablePanels(): Set<PanelId> {
  const out = new Set<PanelId>(["chatMode", "cards", "settings"]);
  for (const g of MORE_GROUPS) for (const id of g.items) out.add(id);
  for (const c of SETTINGS_CATEGORIES) out.add(c.id);
  return out;
}
