// SPDX-License-Identifier: AGPL-3.0-or-later
// Bulk Character Card import: many files (multi-select or a whole folder), processed
// one by one with progress, skipping duplicates. Pure: file reading is injected.

import { parseCardFile } from "./cards";
import { normalizeForMatch } from "./text";
import type { CharacterCard } from "./types";

export interface CardSource {
  /** File name shown in the summary (and used to filter by extension). */
  name: string;
  read: () => Promise<Uint8Array>;
}

export interface CardBatchResult {
  imported: CharacterCard[];
  duplicates: string[];
  failures: { name: string; reason: string }[];
}

export const CARD_EXTENSIONS = [".json", ".png"];

export function isCardFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return CARD_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Same card = same name and same description (case/accents/whitespace ignored). */
export function cardFingerprint(card: Pick<CharacterCard, "name" | "description">): string {
  const squash = (t: string) => normalizeForMatch(t).replace(/\s+/g, " ").trim();
  return `${squash(card.name)}|${squash(card.description).slice(0, 500)}`;
}

export async function importCardBatch(
  sources: CardSource[],
  existing: CharacterCard[],
  onProgress?: (done: number, total: number, current: string) => void,
  /** v0.5: called for each new card with its file bytes (e.g. to keep the PNG as avatar). */
  onCard?: (card: CharacterCard, bytes: Uint8Array) => Promise<void>,
): Promise<CardBatchResult> {
  const seen = new Set(existing.map(cardFingerprint));
  const result: CardBatchResult = { imported: [], duplicates: [], failures: [] };
  for (const [i, source] of sources.entries()) {
    onProgress?.(i, sources.length, source.name);
    try {
      const bytes = await source.read();
      const card = parseCardFile(bytes);
      const fp = cardFingerprint(card);
      if (seen.has(fp)) {
        result.duplicates.push(`${source.name} (${card.name})`);
      } else {
        seen.add(fp);
        await onCard?.(card, bytes)?.catch(() => undefined);
        result.imported.push(card);
      }
    } catch (e) {
      result.failures.push({ name: source.name, reason: (e instanceof Error ? e.message : String(e)) || "?" });
    }
    // Yield to the UI between files so progress can render.
    await new Promise((r) => setTimeout(r, 0));
  }
  onProgress?.(sources.length, sources.length, "");
  return result;
}

/** Readable file name from a SAF content:// URI (…/document/primary%3ADownload%2Fcards%2Fx.png). */
export function nameFromSafUri(uri: string): string {
  let decoded = uri;
  try {
    decoded = decodeURIComponent(uri);
  } catch {
    // keep raw
  }
  const tail = decoded.split("/").pop() ?? decoded;
  return tail.split(":").pop() ?? tail;
}
