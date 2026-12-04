// SPDX-License-Identifier: AGPL-3.0-or-later
// Memory consolidation: the model rewrites the 3 memory layers from the latest events,
// may create new Macro categories, and produces lorebook entries.

import type { Prompt, State } from "@waidrin/engine";
import * as z from "zod/v4";
import { eventsToText, type Lang, macroToText } from "./memory";
import type { GameExtrasData, MemorySettings } from "./types";

export const ConsolidationSchema = z.object({
  immediate: z.string().max(3000),
  recent: z.string().max(3000),
  macro: z
    .object({
      category: z.string().trim().min(1).max(60),
      content: z.string().max(3000),
    })
    .array()
    .max(12),
  newCategories: z.string().trim().min(1).max(60).array().max(5),
  lore: z
    .object({
      title: z.string().trim().min(1).max(100),
      keywords: z.string().trim().min(1).max(60).array().min(1).max(6),
      content: z.string().trim().min(1).max(2000),
      relevance: z.number().min(0).max(100),
    })
    .array()
    .max(8),
});

const LANGUAGE: Record<Lang, string> = { es: "Spanish", en: "English" };

export function buildConsolidationPrompt(state: State, extras: GameExtrasData, settings: MemorySettings, lang: Lang): Prompt {
  // The new events get about a third of the input budget (they are the bulk of the prompt).
  const eventsBudget = Math.max(800, Math.floor(state.inputLength * 0.35));
  const events = eventsToText(state, extras.consolidatedEventIndex, eventsBudget) || "(no new events)";
  const categories = extras.memory.macro.map((c) => c.name).join(", ");
  const macro = macroToText(extras.memory.macro, Math.floor(settings.macroBudget / 2)) || "(empty)";
  const languageLine =
    lang === "en"
      ? ""
      : ` Write all memory text, category names and lore in ${LANGUAGE[lang]}. JSON keys must stay in English.`;

  const user = `This is a fantasy adventure RPG set in the world of ${state.world.name}. ${state.world.description}

The protagonist is ${state.protagonist.name}. ${state.protagonist.biography}

CURRENT MEMORY

Registered long-term (macro) categories: ${categories}

${macro}

Recent memory: ${extras.memory.recent.trim().slice(-2500) || "(empty)"}

Current situation: ${extras.memory.immediate.trim() || "(empty)"}

NEW STORY EVENTS SINCE THE LAST CONSOLIDATION

${events}

TASK

Update the memory of this adventure from the new events. Return a JSON object with:
"immediate": the current situation in 2-4 sentences (where the protagonist is, who is present, what is happening right now).
"recent": a concise summary of the new events (at most 150 words).
"macro": for each long-term category that changed, the complete updated content (at most 120 words each, only facts that will matter later). Use the registered categories. If an important kind of information has no category yet (for example factions, inventory, quests, relationships), you may create a new category: use it here and also list its name in "newCategories".
"newCategories": names of the new categories you created (can be empty).
"lore": up to 6 entries for important named characters, places, objects or factions that appeared or changed. Each has a "title", 1-4 "keywords" (names exactly as they appear in the story), the "content" (at most 80 words) and a "relevance" from 0 to 100.
Refer to the protagonist by name. Do not invent facts.`;

  return {
    system: `You are the memory keeper of a text-based role-playing game. You write compact, factual memory notes.${languageLine}`,
    user: lang === "en" ? user : `${user}\n\n(Write the memory text in ${LANGUAGE[lang]}.)`,
  };
}
