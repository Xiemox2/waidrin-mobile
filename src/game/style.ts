// SPDX-License-Identifier: AGPL-3.0-or-later
// Per-game narration style (tone, length, point of view...), injected into the
// narration prompt through the engine's `getNarrationStyle` hook. Pure.

import type { GameStyle } from "./types";

export const DEFAULT_STYLE: GameStyle = { tone: "", length: "default", pov: "default", tense: "default", dialogue: "default", extra: "" };

const LENGTH: Record<Exclude<GameStyle["length"], "default">, string> = {
  short: "Keep each narration short: 1 paragraph, no more than 80 words.",
  medium: "Write 2-3 paragraphs (no more than 200 words in total).",
  long: "Write 4-6 rich paragraphs (up to about 450 words).",
};

const POV: Record<Exclude<GameStyle["pov"], "default">, string> = {
  second: 'Narrate in the second person, addressing the protagonist as "you".',
  first: "Narrate in the first person, from the protagonist's point of view (I/me).",
  third: "Narrate in the third person, referring to the protagonist by name (not as \"you\").",
};

const TENSE: Record<Exclude<GameStyle["tense"], "default">, string> = {
  present: "Use the present tense.",
  past: "Use the past tense.",
};

const DIALOGUE: Record<Exclude<GameStyle["dialogue"], "default">, string> = {
  more: "Make dialogue the main part of the narration.",
  balanced: "Balance dialogue and description.",
  less: "Favour description and atmosphere over dialogue.",
};

/** Text for the narration prompt; "" when everything is default. */
export function buildStyleText(style: GameStyle | undefined): string {
  if (!style) return "";
  const lines: string[] = [];
  if (style.tone.trim()) lines.push(`Tone: ${style.tone.trim()}.`);
  if (style.length !== "default") lines.push(LENGTH[style.length]);
  if (style.pov !== "default") lines.push(POV[style.pov]);
  if (style.tense !== "default") lines.push(TENSE[style.tense]);
  if (style.dialogue !== "default") lines.push(DIALOGUE[style.dialogue]);
  if (style.extra.trim()) lines.push(style.extra.trim());
  return lines.join("\n\n");
}
