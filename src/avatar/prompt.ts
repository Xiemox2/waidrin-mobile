// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5.1 instructions that tell the model about the avatar tags and which expressions the
// sprite packs offer. Empty when the model control is off (or there is nothing to animate).

import { getState } from "@waidrin/engine";
import { getSettings } from "../settings/store";
import type { CharacterCard } from "../game/types";
import { spriteExpressions, useSprites } from "../vn/library";
import { avatarInstructions } from "./tags";

/** For the narration prompt (Visual Novel mode): the characters of the current scene. */
export function gameAvatarInstructions(): string {
  const s = getSettings();
  if (!s.avatar.modelControl || !s.vn.enabled) return "";
  const sets = useSprites.getState().sets;
  const state = getState();
  const here = state.characters.filter((c) => c.locationIndex === state.protagonist.locationIndex).slice(0, 6);
  const expressions: Record<string, string[]> = {};
  for (const c of here) {
    const e = spriteExpressions(sets, c.name);
    if (e.length > 0) expressions[c.name] = e;
  }
  return avatarInstructions({ expressions, multi: true });
}

/** For Chat / Agent mode: only when the character has a sprite pack or an avatar image. */
export function chatAvatarInstructions(card: CharacterCard | null): string {
  const s = getSettings();
  if (!s.avatar.modelControl || !s.vn.avatarsInChat || !card) return "";
  const e = spriteExpressions(useSprites.getState().sets, card.name);
  if (e.length === 0 && !card.avatar) return "";
  return avatarInstructions({ expressions: e.length > 0 ? { [card.name]: e } : {}, multi: false });
}
