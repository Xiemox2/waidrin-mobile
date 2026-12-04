// SPDX-License-Identifier: AGPL-3.0-or-later
// Data saved with every game (save slot) on top of Waidrin's own state (Phase 2).

export interface MacroCategory {
  name: string;
  content: string;
  /** "builtin" categories exist from the start; "model" ones were created during consolidation. */
  origin: "builtin" | "model" | "user";
  createdTurn: number;
}

export interface MemoryLayers {
  /** Long-term memory, organised in categories registered here. */
  macro: MacroCategory[];
  /** Rolling summary of recent events (scene summaries + consolidations). */
  recent: string;
  /** What is happening right now (replaced on every consolidation). */
  immediate: string;
}

export type LoreSource = "user" | "consolidation" | "scene" | "card" | "memory";

export interface LoreEntry {
  id: string;
  title: string;
  keywords: string[];
  content: string;
  /** 0-100: higher wins when the budget is tight. */
  relevance: number;
  enabled: boolean;
  /** Always injected (still subject to the budget). */
  constant: boolean;
  source: LoreSource;
  updatedAt: number;
}

/** Normalised Character Card (V1/V2/V3). */
export interface CharacterCard {
  id: string;
  spec: "v1" | "v2" | "v3";
  name: string;
  nickname?: string;
  description: string;
  personality: string;
  scenario: string;
  firstMessage: string;
  creator?: string;
  tags: string[];
  book: { name: string; keys: string[]; content: string; enabled: boolean; constant: boolean; priority: number }[];
  importedAt: number;
}

export interface ConsolidationRecord {
  at: number;
  turn: number;
  newCategories: string[];
  loreEntries: number;
}

export interface GameExtrasData {
  version: 1;
  memory: MemoryLayers;
  lorebook: LoreEntry[];
  cards: CharacterCard[];
  /** Card used as protagonist when the world is generated (if any). */
  protagonistCardId: string | null;
  /** Completed chat turns in this game. */
  turn: number;
  lastConsolidationTurn: number;
  /** Index into Waidrin's `events` up to which events were consolidated. */
  consolidatedEventIndex: number;
  /** Number of scene summaries (location change events) already copied into memory. */
  scenesProcessed: number;
  consolidations: ConsolidationRecord[];
}

export interface MemorySettings {
  memoryEnabled: boolean;
  macroBudget: number;
  recentBudget: number;
  immediateBudget: number;
  loreEnabled: boolean;
  loreBudget: number;
  autoConsolidate: boolean;
  consolidateEvery: number;
  /** Max share of the model's input budget that memory + lore may take (0.1-0.8). */
  maxShare: number;
  /** How many recent story events are scanned for lorebook keywords. */
  scanDepth: number;
}

export const DEFAULT_MEMORY_SETTINGS: MemorySettings = {
  memoryEnabled: true,
  macroBudget: 5000,
  recentBudget: 3000,
  immediateBudget: 2000,
  loreEnabled: true,
  loreBudget: 1500,
  autoConsolidate: true,
  consolidateEvery: 20,
  maxShare: 0.4,
  scanDepth: 4,
};
