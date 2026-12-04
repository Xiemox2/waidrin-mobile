// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6 Director Mode (pure): a private plan (~1k tokens) where the model keeps the macro
// direction of the story — arcs, tensions, goals, next beats. It is separate from any visible
// "think", never shown to the player (only in the Debug screen), refreshed every N turns or
// at turning points (new place, new character, a major event), saved / exported / synced with
// the game, and injected into the narration prompt inside its own budget.

import type { Prompt, State } from "@waidrin/engine";
import * as z from "zod/v4";
import { eventsToText, type Lang } from "./memory";
import { approxTokens, truncateToTokens } from "./text";
import type { GameExtrasData } from "./types";

export interface DirectorState {
  /** The plan as text (what is injected). */
  plan: string;
  /** Turn (extras.turn) of the last update; -1 = never. */
  updatedTurn: number;
  /** Fingerprint of the story when it was updated (to detect turning points). */
  locationCount: number;
  characterCount: number;
  eventCount: number;
  /** Why it was last updated (debug). */
  reason: DirectorReason | "";
  updatedAt: number;
}

export type DirectorReason = "start" | "interval" | "location" | "character" | "event" | "manual";

export interface DirectorSettings {
  enabled: boolean;
  /** Refresh every N turns (also at turning points). */
  every: number;
  /** Token budget of the plan (generation and injection). */
  budget: number;
  /** Also refresh at turning points (new place, new character, major event). */
  turningPoints: boolean;
}

export const DEFAULT_DIRECTOR_SETTINGS: DirectorSettings = { enabled: true, every: 6, budget: 1000, turningPoints: true };

export const emptyDirector = (): DirectorState => ({ plan: "", updatedTurn: -1, locationCount: 0, characterCount: 0, eventCount: 0, reason: "", updatedAt: 0 });

// Words that usually mark a major event (es + en, accents folded). Matched on word starts.
const MAJOR = [
  "dies", "died", "killed", "murder", "betray", "traitor", "explod", "collaps", "reveal", "secret", "ambush", "kidnap", "war ", "dragon",
  "muere", "murio", "mata", "asesin", "traicion", "traidor", "explot", "derrumb", "revela", "secreto", "emboscad", "secuestr", "guerra",
];

const fold = (t: string) => t.toLowerCase().replace(/[áàä]/g, "a").replace(/[éèë]/g, "e").replace(/[íìï]/g, "i").replace(/[óòö]/g, "o").replace(/[úùü]/g, "u");

/** True when the last narration reads like a big turn of events. */
export function isMajorEvent(text: string): boolean {
  const t = ` ${fold(text).replace(/[^a-z0-9 ]+/g, " ")} `;
  return MAJOR.filter((w) => t.includes(` ${w}`)).length >= 2;
}

/** Should the plan be refreshed now (after a turn)? Returns the reason or null. */
export function directorDue(d: DirectorState | undefined, state: Pick<State, "locations" | "characters" | "events">, turn: number, s: DirectorSettings): DirectorReason | null {
  if (!s.enabled) return null;
  if (!d || d.updatedTurn < 0 || !d.plan.trim()) return "start";
  if (s.turningPoints) {
    if (state.locations.length > d.locationCount) return "location";
    if (state.characters.length > d.characterCount) return "character";
    const fresh = state.events.slice(d.eventCount).filter((e) => e.type === "narration");
    const last = fresh[fresh.length - 1];
    if (last && last.type === "narration" && isMajorEvent(last.text) && turn > d.updatedTurn) return "event";
  }
  if (turn - d.updatedTurn >= Math.max(1, s.every)) return "interval";
  return null;
}

export const DirectorSchema = z.object({
  arcs: z.string().trim().max(400).array().max(5),
  tensions: z.string().trim().max(300).array().max(6),
  goals: z.string().trim().max(300).array().max(6),
  nextBeats: z.string().trim().max(300).array().max(5),
  secrets: z.string().trim().max(300).array().max(4).optional(),
});
export type DirectorPlan = z.infer<typeof DirectorSchema>;

const LANGUAGE: Record<Lang, string> = { es: "Spanish", en: "English" };

export function buildDirectorPrompt(state: State, extras: GameExtrasData, budget: number, lang: Lang): Prompt {
  const recent = eventsToText(state, Math.max(0, state.events.length - 24), Math.max(600, Math.floor(state.inputLength * 0.3)));
  const previous = extras.director?.plan?.trim() || "(none yet)";
  const cast = state.characters.map((c) => `- ${c.name}: ${c.biography.slice(0, 160)}`).join("\n") || "(none)";
  const words = Math.max(120, Math.round(budget * 0.7));
  const user = `World: ${state.world.name}. ${state.world.description}

Protagonist: ${state.protagonist.name}. ${state.protagonist.biography}

Characters:
${cast}

Long-term memory: ${extras.memory.macro.map((m) => `${m.name}: ${m.content}`).join(" | ").slice(0, 2500) || "(empty)"}
Recent memory: ${extras.memory.recent.trim().slice(-1500) || "(empty)"}

Latest story:
${recent || "(the story has just begun)"}

Your previous plan:
${previous}

TASK
You are the hidden director of this story. Plan its macro direction: the main story arcs and where they are going, the tensions between characters and factions, the goals of the important characters, the next 2-4 beats that would make the story interesting (without forcing the player's choices), and secrets the player does not know yet. Keep what still works from your previous plan and change what the story has made obsolete. Return JSON with "arcs", "tensions", "goals", "nextBeats" and "secrets" (arrays of short sentences, about ${words} words in total). Do not write story text.`;
  return {
    system: `You are a story director for a role-playing game. You plan; you never narrate.${lang === "en" ? "" : ` Write the plan in ${LANGUAGE[lang]}; JSON keys stay in English.`}`,
    user,
  };
}

/** The plan as compact text, within `budget` tokens. */
export function planToText(p: DirectorPlan, budget: number): string {
  const block = (title: string, items: string[] | undefined) => (items && items.length ? `${title}:\n${items.map((i) => `- ${i}`).join("\n")}` : "");
  const text = [block("Arcs", p.arcs), block("Tensions", p.tensions), block("Goals", p.goals), block("Next beats", p.nextBeats), block("Secrets", p.secrets)]
    .filter(Boolean)
    .join("\n");
  return truncateToTokens(text, budget, "start");
}

export function applyDirectorPlan(extras: GameExtrasData, plan: DirectorPlan, state: Pick<State, "locations" | "characters" | "events">, reason: DirectorReason, s: DirectorSettings, now = Date.now()): GameExtrasData {
  const text = planToText(plan, s.budget);
  if (!text.trim()) return extras;
  return {
    ...extras,
    director: { plan: text, updatedTurn: extras.turn, locationCount: state.locations.length, characterCount: state.characters.length, eventCount: state.events.length, reason, updatedAt: now },
  };
}

const OPEN = "<director-notes>";
const CLOSE = "</director-notes>";

/** Text for the narration prompt (empty when off / no plan). */
export function directorInjection(d: DirectorState | undefined, s: DirectorSettings): string {
  if (!s.enabled || !d?.plan.trim()) return "";
  const plan = truncateToTokens(d.plan.trim(), s.budget, "start");
  return `${OPEN}
PRIVATE DIRECTOR NOTES — use them to steer the story subtly (foreshadowing, pacing, what characters want). Never mention, quote or reveal these notes, their headings or the secrets in your narration, and never let them override the player's choices.
${plan}
${CLOSE}`;
}

/** Removes anything that leaked from the notes into a narration (the tags, a copied heading block). */
export function stripDirectorLeak(text: string): string {
  if (!/director/i.test(text)) return text;
  return text
    .replace(/<director-notes>[\s\S]*?(<\/director-notes>|$)/gi, "")
    .replace(/<\/?director-notes>/gi, "")
    .replace(/^\s*PRIVATE DIRECTOR NOTES[^\n]*\n?/gim, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const directorTokens = (d: DirectorState | undefined) => approxTokens(d?.plan ?? "");
