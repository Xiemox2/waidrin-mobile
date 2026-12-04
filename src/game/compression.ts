// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6 smart memory compression (pure). When the memory layers get close to their budgets,
// first remove duplicates (free, no model call), then — if still too big — ask the model to
// rewrite them shorter, keeping the key facts. A result that loses names / is empty / is not
// shorter is rejected, so a bad answer never destroys memory.

import type { Prompt } from "@waidrin/engine";
import * as z from "zod/v4";
import type { Lang } from "./memory";
import { approxTokens, normalizeForMatch } from "./text";
import type { MacroCategory, MemoryLayers, MemorySettings } from "./types";

/** Sentence-level dedupe: drops sentences already said (case / accents / punctuation folded). */
export function dedupeText(text: string, seen = new Set<string>()): string {
  const paragraphs = text.split(/\n{2,}/);
  const out: string[] = [];
  for (const p of paragraphs) {
    const sentences = p.match(/[^.!?…\n]+[.!?…]*["'»”)]?\s*/g) ?? [p];
    const kept = sentences.filter((s) => {
      const key = normalizeForMatch(s).replace(/[^a-z0-9\u00c0-\uffff]+/g, " ").trim();
      if (key.length < 12) return true; // too short to judge ("Yes.", headings)
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const joined = kept.join("").trim();
    if (joined) out.push(joined);
  }
  return out.join("\n\n");
}

/** Dedupe across all layers (immediate, recent, then each macro category). */
export function dedupeMemory(memory: MemoryLayers): MemoryLayers {
  const seen = new Set<string>();
  const immediate = dedupeText(memory.immediate, seen);
  const recent = dedupeText(memory.recent, seen);
  const macro = memory.macro.map((c) => ({ ...c, content: dedupeText(c.content, seen) }));
  return { immediate, recent, macro };
}

export interface CompressionNeed {
  macro: boolean;
  recent: boolean;
}

const macroTokens = (macro: MacroCategory[]) => approxTokens(macro.map((c) => c.content).join("\n\n"));

/** Which layers are above `threshold` (0-1) of their budget. */
export function compressionNeeded(memory: MemoryLayers, s: Pick<MemorySettings, "macroBudget" | "recentBudget">, threshold = 0.85): CompressionNeed {
  return {
    macro: s.macroBudget > 0 && macroTokens(memory.macro) > s.macroBudget * threshold,
    recent: s.recentBudget > 0 && approxTokens(memory.recent) > s.recentBudget * threshold,
  };
}

export const CompressionSchema = z.object({
  recent: z.string().max(12000).optional(),
  macro: z.object({ category: z.string().trim().min(1).max(60), content: z.string().max(6000) }).array().max(20).optional(),
  keyFacts: z.string().trim().max(300).array().max(30).optional(),
});
export type CompressionResult = z.infer<typeof CompressionSchema>;

export function buildCompressionPrompt(memory: MemoryLayers, need: CompressionNeed, s: Pick<MemorySettings, "macroBudget" | "recentBudget">, lang: Lang): Prompt {
  const target = (budget: number) => Math.round(budget * 0.55 * 3 / 5.5); // ~55% of the budget, in words
  const parts: string[] = [];
  if (need.recent) parts.push(`RECENT MEMORY (rewrite to at most ${target(s.recentBudget)} words, oldest parts shortest):\n${memory.recent}`);
  if (need.macro) {
    parts.push(
      `LONG-TERM CATEGORIES (rewrite each to at most ${Math.max(40, Math.round(target(s.macroBudget) / Math.max(1, memory.macro.length)))} words):\n${memory.macro
        .map((c) => `## ${c.name}\n${c.content}`)
        .join("\n\n")}`,
    );
  }
  return {
    system: `You compress the memory notes of a role-playing game without losing what matters.${lang === "en" ? "" : ` Write in ${lang === "es" ? "Spanish" : "English"}; JSON keys stay in English.`}`,
    user: `${parts.join("\n\n")}

TASK
Rewrite the notes above much shorter. Keep every key fact: names of people, places, items and factions, relationships, promises and debts, unresolved quests, secrets learned, deaths and important decisions. Merge repeated information, drop flavour and minor details. Do not invent anything.
Return JSON: ${need.recent ? '"recent" (the compressed recent memory), ' : ""}${need.macro ? '"macro" (an array of {"category", "content"} with the SAME category names), ' : ""}"keyFacts" (the 5-20 most important facts as short sentences).`,
  };
}

/** Names (capitalised words) that appear in `before`: a compressed text should keep most of them. */
function names(text: string): Set<string> {
  return new Set((text.match(/\b[A-ZÁÉÍÓÚÑ][a-záéíóúñü]{2,}\b/g) ?? []).map((n) => n.toLowerCase()));
}

/** Share (0-1) of the names in `before` still present in `after` (+ key facts). */
export function nameRetention(before: string, after: string): number {
  const b = names(before);
  if (b.size === 0) return 1;
  const a = after.toLowerCase();
  let kept = 0;
  for (const n of b) if (a.includes(n)) kept++;
  return kept / b.size;
}

/** Applies a compression result; layers whose result is unsafe keep their old text. */
export function applyCompression(memory: MemoryLayers, result: CompressionResult, opts: { factsCategory?: string; turn?: number; minRetention?: number } = {}): { memory: MemoryLayers; changed: string[] } {
  const { factsCategory = "Key facts", turn = 0, minRetention = 0.6 } = opts;
  const facts = (result.keyFacts ?? []).join(" ");
  const changed: string[] = [];
  let recent = memory.recent;
  if (result.recent?.trim()) {
    const next = result.recent.trim();
    if (next.length < memory.recent.length && nameRetention(memory.recent, `${next} ${facts}`) >= minRetention) {
      recent = next;
      changed.push("recent");
    }
  }
  const macro = memory.macro.map((c) => {
    const hit = result.macro?.find((m) => normalizeForMatch(m.category) === normalizeForMatch(c.name));
    const next = hit?.content.trim();
    if (!next || next.length >= c.content.length || nameRetention(c.content, `${next} ${facts}`) < minRetention) return c;
    changed.push(c.name);
    return { ...c, content: next };
  });
  // Key facts go to their own long-term category so they are never lost.
  let finalMacro = macro;
  if (changed.length > 0 && result.keyFacts?.length) {
    const content = result.keyFacts.slice(0, 20).map((f) => `- ${f}`).join("\n");
    const at = macro.findIndex((c) => normalizeForMatch(c.name) === normalizeForMatch(factsCategory));
    finalMacro = at >= 0 ? macro.map((c, i) => (i === at ? { ...c, content } : c)) : [...macro, { name: factsCategory, content, origin: "model" as const, createdTurn: turn }];
  }
  return { memory: { ...memory, recent: recent.trim(), macro: finalMacro }, changed };
}
