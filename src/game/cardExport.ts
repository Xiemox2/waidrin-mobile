// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 Character Card export: V2 ("chara_card_v2") and V3 ("chara_card_v3") JSON, and PNG
// cards with both `chara` (V2) and `ccv3` (V3) tEXt chunks, readable by SillyTavern and by
// this app. Pure (fflate for zlib / UTF-8); no Buffer, works on Hermes and Node.

import { strToU8, zlibSync } from "fflate";
import { bytesToBase64, isPng } from "./cards";
import { newEntry } from "./lorebook";
import type { CharacterCard } from "./types";
import { toCharacterBookEntry } from "./worldInfo";

type Json = Record<string, unknown>;

function bookOf(card: CharacterCard): Json | undefined {
  if (card.book.length === 0) return undefined;
  return {
    name: `${card.name} lorebook`,
    entries: card.book.map((b, i) =>
      toCharacterBookEntry(
        newEntry({ title: b.name || b.keys[0] || `#${i + 1}`, keywords: b.keys, content: b.content, enabled: b.enabled, constant: b.constant, relevance: Math.max(0, Math.min(100, b.priority)), ...(b.wi ?? {}) }),
        i,
      ),
    ),
  };
}

function commonData(card: CharacterCard): Json {
  const data: Json = {
    name: card.name,
    description: card.description,
    personality: card.personality,
    scenario: card.scenario,
    first_mes: card.firstMessage,
    mes_example: card.mesExample ?? "",
    creator_notes: card.creatorNotes ?? "",
    system_prompt: card.systemPrompt ?? "",
    post_history_instructions: card.postHistoryInstructions ?? "",
    alternate_greetings: card.alternateGreetings ?? [],
    tags: card.tags,
    creator: card.creator ?? "",
    character_version: card.characterVersion ?? "",
    extensions: card.extensions ?? {},
  };
  const book = bookOf(card);
  if (book) data.character_book = book;
  return data;
}

export function cardToV2(card: CharacterCard): Json {
  return { spec: "chara_card_v2", spec_version: "2.0", data: commonData(card) };
}

export function cardToV3(card: CharacterCard): Json {
  return {
    spec: "chara_card_v3",
    spec_version: "3.0",
    data: {
      ...commonData(card),
      nickname: card.nickname ?? "",
      group_only_greetings: [],
      assets: [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }],
    },
  };
}

// --- PNG -----------------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const latin1Bytes = (s: string) => Uint8Array.from(s, (ch) => ch.charCodeAt(0) & 0xff);

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(latin1Bytes(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

const SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

/** A plain PNG (solid colour with a lighter frame) for cards without a PNG avatar. */
export function placeholderPng(width = 256, height = 384, rgb: [number, number, number] = [43, 33, 24]): Uint8Array {
  const raw = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const edge = x < 6 || y < 6 || x >= width - 6 || y >= height - 6;
      const o = row + 1 + x * 3;
      raw[o] = edge ? 201 : rgb[0];
      raw[o + 1] = edge ? 162 : rgb[1];
      raw[o + 2] = edge ? 39 : rgb[2];
    }
  }
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  return concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", zlibSync(raw, { level: 9 })), chunk("IEND", new Uint8Array(0))]);
}

/** Writes the card into `png` (or a placeholder): old chara/ccv3 chunks are replaced. */
export function writeCardPng(card: CharacterCard, png: Uint8Array | null): Uint8Array {
  const base = png && isPng(png) ? png : placeholderPng();
  const kept: Uint8Array[] = [SIGNATURE];
  let pos = 8;
  let iend: Uint8Array | null = null;
  while (pos + 8 <= base.length) {
    const length = ((base[pos] << 24) | (base[pos + 1] << 16) | (base[pos + 2] << 8) | base[pos + 3]) >>> 0;
    const type = String.fromCharCode(base[pos + 4], base[pos + 5], base[pos + 6], base[pos + 7]);
    const whole = base.subarray(pos, pos + 12 + length);
    if (type === "IEND") {
      iend = whole;
      break;
    }
    let drop = false;
    if (type === "tEXt" || type === "iTXt" || type === "zTXt") {
      const data = base.subarray(pos + 8, pos + 8 + length);
      const zero = data.indexOf(0);
      const key = zero > 0 ? String.fromCharCode(...data.subarray(0, zero)).toLowerCase() : "";
      drop = key === "chara" || key === "ccv3";
    }
    if (!drop) kept.push(whole);
    pos += 12 + length;
  }
  const text = (key: string, json: Json) => chunk("tEXt", concat([latin1Bytes(key), new Uint8Array([0]), latin1Bytes(bytesToBase64(strToU8(JSON.stringify(json))))]));
  kept.push(text("chara", cardToV2(card)), text("ccv3", cardToV3(card)), iend ?? chunk("IEND", new Uint8Array(0)));
  return concat(kept);
}

/** File-name-safe card name. */
export function cardFileName(card: CharacterCard, ext: "json" | "png", suffix = ""): string {
  // No \p{L} regexes on Hermes: keep letters with explicit ranges.
  const base = card.name.replace(/[^A-Za-z0-9\u00C0-\uFFFF]+/g, "_").replace(/^_+|_+$/g, "") || "card";
  return `${base}${suffix}.${ext}`;
}
