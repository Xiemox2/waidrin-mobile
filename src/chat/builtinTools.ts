// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 built-in tools that read the current game: its vector memory (RAG) and lorebook.
// They are offered to the game-mode research step and to Chat / Agent mode (pure parts here;
// the RAG search is injected so this file stays testable).

import { stripAvatarTags } from "../avatar/tags";
import type { Event } from "@waidrin/engine";
import { approxTokens, normalizeForMatch, truncateToTokens } from "../game/text";
import type { LoreEntry } from "../game/types";
import type { ToolManifest } from "./tools";

const manifest = (name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolManifest => ({
  name,
  description,
  parameters: { type: "object", properties, required },
  network: false,
  // Never executed: builtins are run by runBuiltinTool. Present only to satisfy the manifest shape.
  implementation: { type: "js", code: "return null;" },
});

export const BUILTIN_TOOLS: ToolManifest[] = [
  manifest(
    "search_story_memory",
    "Search earlier moments of the current adventure (what happened, who said what). Use it when the player refers to something from the past.",
    { query: { type: "string", description: "What to look for, in a few words" } },
    ["query"],
  ),
  manifest(
    "lookup_lorebook",
    "Look up facts about people, places, items or rules of this world in the lorebook.",
    { query: { type: "string", description: "Name or topic" } },
    ["query"],
  ),
];

export const isBuiltin = (name: string) => BUILTIN_TOOLS.some((t) => t.name === name);

const words = (q: string) =>
  normalizeForMatch(q)
    .split(/[^a-z0-9\u00c0-\uffff]+/)
    .filter((w) => w.length > 2);

/** Lorebook entries matching the words of `query` (title > keywords > content), best first. */
export function searchLorebook(entries: LoreEntry[], query: string, limit = 4, budget = 700): string {
  const ws = words(query);
  if (ws.length === 0) return "No matching lorebook entries.";
  const scored = entries
    .filter((e) => e.enabled && e.content.trim())
    .map((e) => {
      const title = normalizeForMatch(e.title);
      const keys = normalizeForMatch(e.keywords.join(" "));
      const content = normalizeForMatch(e.content);
      const score = ws.reduce((s, w) => s + (title.includes(w) ? 5 : 0) + (keys.includes(w) ? 3 : 0) + (content.includes(w) ? 1 : 0), 0);
      return { e, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  if (scored.length === 0) return "No matching lorebook entries.";
  let used = 0;
  const out: string[] = [];
  for (const { e } of scored) {
    const text = `[${e.title}] ${truncateToTokens(e.content.trim(), 250)}`;
    if (used + approxTokens(text) > budget) break;
    out.push(text);
    used += approxTokens(text);
  }
  return out.join("\n\n");
}

/** Fallback when the vector memory is off: story passages containing the query words. */
export function keywordSearchEvents(events: Event[], query: string, limit = 4): string {
  const ws = words(query);
  if (ws.length === 0) return "Nothing found.";
  const hits: { i: number; text: string; score: number }[] = [];
  events.forEach((e, i) => {
    const text = e.type === "narration" ? stripAvatarTags(e.text) : e.type === "action" ? `(action) ${e.action}` : e.type === "location_change" && e.summary ? `(summary) ${e.summary}` : "";
    if (!text) return;
    const n = normalizeForMatch(text);
    const score = ws.filter((w) => n.includes(w)).length;
    if (score > 0) hits.push({ i, text: text.replace(/\*\*/g, ""), score });
  });
  if (hits.length === 0) return "Nothing found.";
  return hits
    .sort((a, b) => b.score - a.score || b.i - a.i)
    .slice(0, limit)
    .sort((a, b) => a.i - b.i)
    .map((h) => `- ${truncateToTokens(h.text, 150)}`)
    .join("\n\n");
}

export interface BuiltinContext {
  lorebook: LoreEntry[];
  events: Event[];
  /** Vector search (null when the vector memory is off). */
  searchMemory: ((query: string) => Promise<string>) | null;
}

export async function runBuiltinTool(name: string, args: Record<string, unknown>, ctx: BuiltinContext): Promise<string> {
  const query = String(args.query ?? "").slice(0, 300);
  if (name === "lookup_lorebook") return searchLorebook(ctx.lorebook, query);
  if (name === "search_story_memory") {
    const found = ctx.searchMemory ? await ctx.searchMemory(query) : "";
    return found || keywordSearchEvents(ctx.events, query);
  }
  throw new Error(`Unknown built-in tool ${name}`);
}

/** System prompt of the research step that runs before a narration (game mode). */
export function researchSystemPrompt(protagonist: string): string {
  return `You help the narrator of a role-playing game. Before the next part of the story is written, look up facts that matter for the player's action using the tools (earlier events, people, places, rules).
Then answer with short notes (at most 120 words) of what you found that is relevant, or "none" if nothing is. Do not write the story yourself. The protagonist is ${protagonist}.`;
}

/** Notes worth injecting ("none", empty or refusals are dropped). */
export function cleanResearchNotes(text: string): string {
  const t = text.trim();
  if (!t || /^(none|nothing|ninguno|nada|n\/a)\.?$/i.test(t)) return "";
  return truncateToTokens(t, 250);
}
