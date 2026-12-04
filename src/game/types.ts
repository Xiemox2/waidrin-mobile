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
  // --- v0.5 advanced World Info (all optional; see worldInfo.ts) ---
  /** Secondary keys, combined with the primary ones by `selectiveLogic`. */
  secondaryKeys?: string[];
  selectiveLogic?: SelectiveLogic;
  /** 0-100 chance of activating when matched (default 100). */
  probability?: number;
  /** Stays active this many turns after activating. */
  sticky?: number;
  /** Cannot activate again for this many turns after it ends. */
  cooldown?: number;
  /** Where it goes: before the memory layers, after them (default) or right after the instructions. */
  position?: LorePosition;
  /** Only one entry of a group is used per turn (chosen by weight). */
  group?: string;
  groupWeight?: number;
  /** Not activated by the content of other entries (recursion). */
  excludeRecursion?: boolean;
  /** Its content does not activate other entries. */
  preventRecursion?: boolean;
}

export type SelectiveLogic = "andAny" | "andAll" | "notAny" | "notAll";
export type LorePosition = "before" | "after" | "end";

/** Per-entry timed effects (sticky / cooldown), by turn number. */
export interface LoreTimer {
  /** Turn in which the entry last activated. */
  lastTurn: number;
  stickyUntil: number;
  cooldownUntil: number;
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
  book: CardBookEntry[];
  importedAt: number;
  // v0.5 (Character Card editor): the rest of the V2/V3 fields, kept for export.
  mesExample?: string;
  alternateGreetings?: string[];
  systemPrompt?: string;
  postHistoryInstructions?: string;
  creatorNotes?: string;
  characterVersion?: string;
  /** Avatar image URI on this phone (the card PNG itself, or one the user picked). */
  avatar?: string;
  /** v0.6.1: 3D avatar (.vrm) URI on this phone (documentDirectory/vrm/). */
  vrm?: string;
  /** Unknown fields of the original card (extensions…), kept on export. */
  extensions?: Record<string, unknown>;
}

/** Advanced World Info fields a card book entry may carry (v0.5). */
export type CardBookAdvanced = Partial<
  Pick<LoreEntry, "secondaryKeys" | "selectiveLogic" | "probability" | "sticky" | "cooldown" | "position" | "group" | "groupWeight" | "excludeRecursion" | "preventRecursion">
>;

export interface CardBookEntry {
  name: string;
  keys: string[];
  content: string;
  enabled: boolean;
  constant: boolean;
  priority: number;
  /** v0.5: secondary keys (AND/NOT), probability, timers… (keys then holds only the primary ones). */
  wi?: CardBookAdvanced;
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
  /** v0.4: per-game narration style. */
  style?: GameStyle;
  /** v0.4: generated images (files in documentDirectory/images/<saveId>/). */
  images?: GameImage[];
  /** v0.4: branches / time travel (never part of its own checkpoints). */
  timeline?: Timeline;
  /** v0.5: World Info sticky / cooldown state. */
  loreTimers?: Record<string, LoreTimer>;
  /**
   * v0.5.1: tools in game mode, chosen when the game is created (through the warning).
   * Missing = off. Never imported from a ZIP / sync: imported games start with tools off.
   */
  toolsEnabled?: boolean;
  /** v0.6: Director Mode plan (private; exported as director.json, synced with the game). */
  director?: import("./director").DirectorState;
}

export type StyleLength = "default" | "short" | "medium" | "long";
export type StylePov = "default" | "second" | "first" | "third";
export type StyleTense = "default" | "present" | "past";
export type StyleDialogue = "default" | "more" | "balanced" | "less";

export interface GameStyle {
  /** Free text: "dark and gritty", "lighthearted comedy"... */
  tone: string;
  length: StyleLength;
  pov: StylePov;
  tense: StyleTense;
  dialogue: StyleDialogue;
  /** Free extra instructions. */
  extra: string;
}

export interface GameImage {
  id: string;
  /** File name inside the save's image folder. */
  file: string;
  /** v0.5: "background" (imported per location, Visual Novel) and "avatar" (per character). */
  kind: "scene" | "character" | "manual" | "background" | "avatar" | "vrm";
  /** Location or character name. */
  subject: string;
  prompt: string;
  backend: string;
  width: number;
  height: number;
  createdAt: number;
}

export interface Checkpoint {
  /** Completed turns at this point. */
  turn: number;
  /** Number of Waidrin events at this point (the branch's events are sliced to it). */
  eventCount: number;
  /** Player action that led here ("" for the start). */
  label: string;
  at: number;
  /** Engine state without `events` (they live once per branch). */
  engine: Record<string, unknown>;
  /** Memory / lorebook / counters at this point. */
  extras: Record<string, unknown>;
}

export interface Branch {
  id: string;
  name: string;
  parentId: string | null;
  /** Checkpoint index in the parent where this branch starts. */
  forkIndex: number | null;
  createdAt: number;
  /** Events of the branch head. */
  events: unknown[];
  checkpoints: Checkpoint[];
}

export interface Timeline {
  version: 1;
  currentBranchId: string;
  branches: Branch[];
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
  /** v0.5: how many times activated entries may activate others (0 = off). */
  recursionDepth?: number;
  /** v0.6: dedupe + compress the layers with the model when they get close to their budgets. */
  smartCompress?: boolean;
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
  recursionDepth: 2,
  smartCompress: true,
};
