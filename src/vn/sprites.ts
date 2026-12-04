// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 sprite packs (pure): which character / expression each image of a ZIP or folder is.
// Supported layouts (SillyTavern style): "Name/joy.png" (one folder per character, maybe
// inside a root folder) or a flat "joy.png, sadness.png…" pack for one character.

import { fold } from "./emotion";

export const SPRITE_EXTENSIONS = [".png", ".webp", ".jpg", ".jpeg", ".gif"];

export const isSpriteFile = (path: string) => {
  const lower = path.toLowerCase();
  return !lower.includes("__macosx/") && !lower.split("/").pop()?.startsWith(".") && SPRITE_EXTENSIONS.some((e) => lower.endsWith(e));
};

export interface SpriteRef {
  character: string;
  expression: string;
  path: string;
}

/** Expression name of a file: "Joy-2.PNG" → "joy". */
export function expressionOf(fileName: string): string {
  const base = fileName.split("/").pop() ?? fileName;
  return base
    .replace(/\.[^.]+$/, "")
    .toLowerCase()
    .replace(/[\s_-]*\d+$/, "")
    .trim();
}

/** Groups the image paths of a pack by character. `fallbackName` names a flat pack. */
export function parseSpritePack(paths: string[], fallbackName: string): Record<string, Record<string, string>> {
  const images = paths.map((p) => p.replace(/\\/g, "/").replace(/^\/+/, "")).filter(isSpriteFile);
  // Drop a single common root folder ("pack/Alice/joy.png" → "Alice/joy.png").
  const parts = images.map((p) => p.split("/"));
  while (parts.length > 0 && parts.every((x) => x.length > 2) && new Set(parts.map((x) => x[0])).size === 1) for (const x of parts) x.shift();
  const out: Record<string, Record<string, string>> = {};
  parts.forEach((x, i) => {
    const character = (x.length >= 2 ? x[x.length - 2] : fallbackName).trim() || fallbackName;
    const expression = expressionOf(x[x.length - 1]);
    if (!expression) return;
    out[character] ??= {};
    out[character][expression] ??= images[i];
  });
  return out;
}

/** Library key for a character name (case / accent / spacing insensitive). */
export function spriteKey(name: string): string {
  // No String.normalize on Hermes: fold the usual accents by hand.
  return fold(name)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "x";
}
