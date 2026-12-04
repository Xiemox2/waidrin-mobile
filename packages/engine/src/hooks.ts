// SPDX-License-Identifier: AGPL-3.0-or-later
// Waidrin Mobile extension points for the vendored Waidrin engine.
// Written 2026 by Hern (a Grok Bot) for Xiemox2. Not part of upstream Waidrin.
//
// The app (memory, lorebook, character cards) plugs into the engine through these
// hooks instead of rewriting the engine. Every hook is optional; with no hooks set
// the engine behaves exactly like upstream Waidrin.

import type { Character, State } from "./state";

export type RawCharacter = Omit<Character, "locationIndex">;

export interface EngineHooks {
  /**
   * Extra background text (long-term memory, lorebook entries...) inserted into every
   * "main" prompt (narration, actions, location checks, new locations/characters),
   * right after the world/protagonist preamble. Its tokens are subtracted from the
   * budget available to the story context. `promptText` is the instruction part of the
   * prompt (it contains the player's action, useful for keyword activation).
   */
  getPromptExtras?: (state: State, promptText: string) => string;

  /**
   * If this returns a character, it becomes the protagonist instead of asking the model
   * to generate one (used for imported Character Cards).
   */
  getProtagonistOverride?: (state: State) => RawCharacter | null | undefined;

  /**
   * Replaces the "<gender> <race>" words of the protagonist generation prompt (e.g.
   * "human" lets the model pick the gender). Return null/"" to keep upstream behaviour.
   */
  getProtagonistDescriptor?: (state: State) => string | null | undefined;

  /**
   * Per-game narration style (tone, length, point of view...). Appended to the narration
   * prompt and given priority over the default style instructions.
   */
  getNarrationStyle?: (state: State) => string | null | undefined;

  /**
   * v0.5: text placed after the instructions of every main prompt (World Info entries
   * with position "end", like SillyTavern's "at depth 0"). Called right after
   * getPromptExtras for the same prompt; its tokens are subtracted from the budget too.
   */
  getPromptSuffix?: (state: State, promptText: string) => string | null | undefined;
}

let hooks: EngineHooks = {};

/** Installs (replaces) the engine hooks. */
export function setEngineHooks(next: EngineHooks): void {
  hooks = next;
}

export function getEngineHooks(): EngineHooks {
  return hooks;
}
