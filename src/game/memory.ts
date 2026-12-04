// SPDX-License-Identifier: AGPL-3.0-or-later
// 3-layer memory (Macro / Recent / Immediate) + what gets injected into the prompts.
// Pure functions (no React Native), unit-tested in tests/phase2.test.ts.

import type { Event, State } from "@waidrin/engine";
import { findActiveEntries, formatEntry, newEntry, selectWithinBudget, upsertEntry } from "./lorebook";
import { approxTokens, extractKeywords, normalizeForMatch, truncateToTokens } from "./text";
import type { GameExtrasData, MacroCategory, MemoryLayers, MemorySettings } from "./types";

export type Lang = "es" | "en";

const LABELS = {
  es: { categories: ["Mundo", "Protagonista", "Personajes", "Trama"], scene: "Escena", memory: "Recuerdo", turns: "Turnos" },
  en: { categories: ["World", "Protagonist", "Characters", "Plot"], scene: "Scene", memory: "Memory", turns: "Turns" },
};

export function labels(lang: Lang) {
  return LABELS[lang] ?? LABELS.en;
}

export function defaultMemory(lang: Lang): MemoryLayers {
  return {
    macro: labels(lang).categories.map((name) => ({ name, content: "", origin: "builtin" as const, createdTurn: 0 })),
    recent: "",
    immediate: "",
  };
}

export function defaultExtras(lang: Lang): GameExtrasData {
  return {
    version: 1,
    memory: defaultMemory(lang),
    lorebook: [],
    cards: [],
    protagonistCardId: null,
    turn: 0,
    lastConsolidationTurn: 0,
    consolidatedEventIndex: 0,
    scenesProcessed: 0,
    consolidations: [],
  };
}

// --- Budgets ---------------------------------------------------------------------

export interface EffectiveBudgets {
  macro: number;
  recent: number;
  immediate: number;
  lore: number;
  cap: number;
  scale: number;
}

/**
 * Memory + lore may take at most `maxShare` of the model's input budget, so that the
 * story context still fits. When the configured budgets are larger (e.g. 5000+3000+2000
 * with an 8k on-device context), all four are scaled down proportionally.
 */
export function effectiveBudgets(settings: MemorySettings, inputLength: number): EffectiveBudgets {
  const share = Math.max(0.1, Math.min(0.8, settings.maxShare || 0.4));
  const cap = Math.floor(inputLength * share);
  const macro = settings.memoryEnabled ? Math.max(0, settings.macroBudget) : 0;
  const recent = settings.memoryEnabled ? Math.max(0, settings.recentBudget) : 0;
  const immediate = settings.memoryEnabled ? Math.max(0, settings.immediateBudget) : 0;
  const lore = settings.loreEnabled ? Math.max(0, settings.loreBudget) : 0;
  const total = macro + recent + immediate + lore;
  const scale = total > cap && total > 0 ? cap / total : 1;
  return {
    macro: Math.floor(macro * scale),
    recent: Math.floor(recent * scale),
    immediate: Math.floor(immediate * scale),
    lore: Math.floor(lore * scale),
    cap,
    scale,
  };
}

export function macroToText(macro: MacroCategory[], budget: number): string {
  const filled = macro.filter((c) => c.content.trim());
  if (filled.length === 0 || budget <= 0) return "";
  const full = filled.map((c) => `[${c.name}] ${c.content.trim()}`);
  if (approxTokens(full.join("\n\n")) <= budget) return full.join("\n\n");
  const perCategory = Math.floor(budget / filled.length);
  return filled.map((c) => `[${c.name}] ${truncateToTokens(c.content.trim(), perCategory - 4)}`).join("\n\n");
}

// --- Injection ---------------------------------------------------------------------

export interface Injection {
  text: string;
  layerTokens: { macro: number; recent: number; immediate: number };
  loreTokens: number;
  budgets: EffectiveBudgets;
  entries: { id: string; title: string; score: number; hits: number }[];
}

/** Text the engine inserts into main prompts (see packages/engine/src/hooks.ts). */
export function buildInjection(
  extras: GameExtrasData,
  settings: MemorySettings,
  inputLength: number,
  scanText: string,
): Injection {
  const budgets = effectiveBudgets(settings, inputLength);
  const parts: string[] = [];

  const macro = settings.memoryEnabled ? macroToText(extras.memory.macro, budgets.macro) : "";
  const recent = settings.memoryEnabled ? truncateToTokens(extras.memory.recent.trim(), budgets.recent, "end") : "";
  const immediate = settings.memoryEnabled ? truncateToTokens(extras.memory.immediate.trim(), budgets.immediate) : "";

  if (macro) parts.push(`Long-term memory of this adventure (stay consistent with it):\n\n${macro}`);
  if (recent) parts.push(`Recent events (summary):\n\n${recent}`);
  if (immediate) parts.push(`Current situation:\n\n${immediate}`);

  let loreTokens = 0;
  let entries: Injection["entries"] = [];
  if (settings.loreEnabled && budgets.lore > 0) {
    const { selected, tokens } = selectWithinBudget(findActiveEntries(extras.lorebook, scanText), budgets.lore);
    if (selected.length > 0) {
      parts.push(`Lore relevant right now:\n\n${selected.map((s) => formatEntry(s.entry)).join("\n\n")}`);
      loreTokens = tokens;
      entries = selected.map((s) => ({ id: s.entry.id, title: s.entry.title, score: s.score, hits: s.hits }));
    }
  }

  return {
    // Paragraphs are separated by blank lines because Waidrin collapses single newlines.
    text: parts.join("\n\n"),
    layerTokens: { macro: approxTokens(macro), recent: approxTokens(recent), immediate: approxTokens(immediate) },
    loreTokens,
    budgets,
    entries,
  };
}

/** Recent story text scanned for lorebook keywords. */
export function buildScanText(events: Event[], depth: number, promptText = ""): string {
  const texts: string[] = [];
  for (let i = events.length - 1; i >= 0 && texts.length < depth; i--) {
    const e = events[i];
    if (e.type === "narration" && e.text) texts.push(e.text);
    else if (e.type === "action") texts.push(e.action);
  }
  return [...texts.reverse(), promptText].join("\n");
}

// --- Story → text ------------------------------------------------------------------

export function eventsToText(state: State, from: number, maxTokens: number): string {
  const lines: string[] = [];
  for (const e of state.events.slice(from)) {
    if (e.type === "action") lines.push(`> ${state.protagonist.name}: ${e.action}`);
    else if (e.type === "narration" && e.text) lines.push(e.text.replace(/\*\*/g, ""));
    else if (e.type === "location_change") {
      const loc = state.locations[e.locationIndex];
      if (loc) lines.push(`[${state.protagonist.name} enters ${loc.name}]`);
    }
  }
  return truncateToTokens(lines.join("\n\n"), maxTokens, "end");
}

// --- Recent layer --------------------------------------------------------------------

/** Keeps the newest paragraphs of `recent` within `budget`; returns what fell off. */
export function trimRecent(recent: string, budget: number): { kept: string; overflow: string[] } {
  const paragraphs = recent.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const overflow: string[] = [];
  while (paragraphs.length > 1 && approxTokens(paragraphs.join("\n\n")) > budget) {
    overflow.push(paragraphs.shift() as string);
  }
  return { kept: paragraphs.join("\n\n"), overflow };
}

/** Appends a paragraph to Recent; paragraphs that overflow the budget go to the lorebook. */
function appendRecent(extras: GameExtrasData, paragraph: string, budget: number, lang: Lang, exclude: string[]): GameExtrasData {
  const combined = [extras.memory.recent.trim(), paragraph.trim()].filter(Boolean).join("\n\n");
  const { kept, overflow } = trimRecent(combined, budget);
  let lorebook = extras.lorebook;
  for (const old of overflow) {
    const keywords = extractKeywords(old, 5, exclude);
    if (keywords.length === 0) continue; // Nothing to activate it with; Macro keeps the gist.
    lorebook = upsertEntry(
      lorebook,
      newEntry({
        title: `${labels(lang).memory}: ${old.slice(0, 40).replace(/\s+\S*$/, "")}…`,
        keywords,
        content: old,
        relevance: 30,
        source: "memory",
      }),
    );
  }
  return { ...extras, lorebook, memory: { ...extras.memory, recent: kept } };
}

// --- Automatic scene summaries -------------------------------------------------------

/**
 * Waidrin writes a summary of the previous scene into every location change event.
 * Copies new summaries into the Recent layer and into a lorebook entry for that place.
 */
export function captureSceneSummaries(extras: GameExtrasData, state: State, settings: MemorySettings, lang: Lang): GameExtrasData {
  let next = extras;
  let seen = 0;
  let previousLocationChange: Extract<Event, { type: "location_change" }> | null = null;
  for (let i = 0; i < state.events.length; i++) {
    const e = state.events[i];
    if (e.type !== "location_change") continue;
    if (e.summary) {
      seen++;
      if (seen > next.scenesProcessed && previousLocationChange) {
        const location = state.locations[previousLocationChange.locationIndex];
        const placeName = location?.name ?? "?";
        const names = previousLocationChange.presentCharacterIndices
          .map((index) => state.characters[index]?.name.split(" ")[0])
          .filter((n): n is string => !!n)
          .filter((n) => normalizeForMatch(e.summary as string).includes(normalizeForMatch(n)))
          .slice(0, 4);
        next = appendRecent(next, `[${labels(lang).scene}: ${placeName}] ${e.summary}`, Math.max(200, settings.recentBudget), lang, [
          state.protagonist.name,
        ]);
        next = {
          ...next,
          lorebook: [
            ...next.lorebook,
            newEntry({
              title: `${labels(lang).scene} ${seen}: ${placeName}`,
              keywords: [placeName, ...names],
              content: e.summary,
              relevance: 40,
              source: "scene",
            }),
          ],
          scenesProcessed: seen,
        };
      }
    }
    previousLocationChange = e;
  }
  return next;
}

// --- Consolidation result ------------------------------------------------------------

export interface ConsolidationResult {
  immediate: string;
  recent: string;
  macro: { category: string; content: string }[];
  newCategories: string[];
  lore: { title: string; keywords: string[]; content: string; relevance: number }[];
}

export function findCategory(macro: MacroCategory[], name: string): number {
  const key = normalizeForMatch(name.trim());
  return macro.findIndex((c) => normalizeForMatch(c.name.trim()) === key);
}

/** Registers a category in Macro if it does not exist yet. */
export function registerCategory(macro: MacroCategory[], name: string, origin: MacroCategory["origin"], turn: number): MacroCategory[] {
  const clean = name.trim().slice(0, 60);
  if (!clean || findCategory(macro, clean) >= 0) return macro;
  return [...macro, { name: clean, content: "", origin, createdTurn: turn }];
}

/** Merges a consolidation result into memory and lorebook. */
export function applyConsolidation(
  extras: GameExtrasData,
  result: ConsolidationResult,
  settings: MemorySettings,
  lang: Lang,
  opts: { eventIndex: number; protagonistName: string },
): GameExtrasData {
  const turn = extras.turn;
  let macro = extras.memory.macro;
  const created: string[] = [];

  for (const name of [...result.newCategories, ...result.macro.map((m) => m.category)]) {
    const before = macro.length;
    macro = registerCategory(macro, name, "model", turn);
    if (macro.length > before) created.push(macro[macro.length - 1].name);
  }

  const perCategory = Math.max(100, Math.floor(settings.macroBudget / Math.max(4, macro.length)) * 2);
  macro = macro.map((c) => ({ ...c }));
  for (const item of result.macro) {
    const index = findCategory(macro, item.category);
    if (index >= 0 && item.content.trim()) {
      macro[index].content = truncateToTokens(item.content.trim(), perCategory);
    }
  }

  let next: GameExtrasData = {
    ...extras,
    memory: {
      ...extras.memory,
      macro,
      immediate: truncateToTokens(result.immediate.trim(), settings.immediateBudget) || extras.memory.immediate,
    },
  };

  if (result.recent.trim()) {
    const header = `[${labels(lang).turns} ${extras.lastConsolidationTurn + 1}-${turn}]`;
    next = appendRecent(next, `${header} ${result.recent.trim()}`, settings.recentBudget, lang, [opts.protagonistName]);
  }

  let lorebook = next.lorebook;
  for (const l of result.lore) {
    if (!l.title.trim() || !l.content.trim()) continue;
    lorebook = upsertEntry(
      lorebook,
      newEntry({ title: l.title.trim(), keywords: l.keywords, content: l.content.trim(), relevance: l.relevance, source: "consolidation" }),
    );
  }

  return {
    ...next,
    lorebook,
    lastConsolidationTurn: turn,
    consolidatedEventIndex: opts.eventIndex,
    consolidations: [
      ...next.consolidations.slice(-19),
      { at: Date.now(), turn, newCategories: created, loreEntries: result.lore.length },
    ],
  };
}

export function memoryTokenUsage(memory: MemoryLayers) {
  return {
    macro: approxTokens(memory.macro.map((c) => c.content).join("\n\n")),
    recent: approxTokens(memory.recent),
    immediate: approxTokens(memory.immediate),
  };
}
