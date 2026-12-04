// SPDX-License-Identifier: AGPL-3.0-or-later
// Character Cards (Tavern V1, V2 "chara_card_v2", V3 "chara_card_v3"), as JSON files
// or PNG images with a `chara` (V2) / `ccv3` (V3) tEXt chunk holding base64 JSON.
// Pure code: no Buffer/TextDecoder/atob, so it runs the same on Hermes and Node.

import type { Gender, Race } from "@waidrin/engine";
import type { RawCharacter } from "@waidrin/engine";
import { newEntry } from "./lorebook";
import { fromSillyTavernEntry } from "./worldInfo";
import { makeId, normalizeForMatch } from "./text";
import type { CardBookAdvanced, CardBookEntry, CharacterCard, LoreEntry } from "./types";

// --- Bytes ------------------------------------------------------------------------

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_LOOKUP = (() => {
  const t = new Int16Array(256).fill(-1);
  for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i;
  t["-".charCodeAt(0)] = 62; // base64url
  t["_".charCodeAt(0)] = 63;
  return t;
})();

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/\-_]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let n = 0;
  for (let i = 0; i < clean.length; i++) {
    const v = B64_LOOKUP[clean.charCodeAt(i)];
    if (v < 0) continue;
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (buffer >> bits) & 0xff;
    }
  }
  return out.subarray(0, n);
}

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Bytes → base64 (no btoa needed; used for ZIP exports and images). */
export function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  const CHUNK = 3 * 4096;
  for (let start = 0; start < bytes.length; start += CHUNK) {
    const end = Math.min(start + CHUNK, bytes.length);
    let out = "";
    for (let i = start; i < end; i += 3) {
      const a = bytes[i];
      const b = i + 1 < end ? bytes[i + 1] : 0;
      const c = i + 2 < end ? bytes[i + 2] : 0;
      const n = (a << 16) | (b << 8) | c;
      out += B64_CHARS[(n >> 18) & 63] + B64_CHARS[(n >> 12) & 63];
      out += i + 1 < end ? B64_CHARS[(n >> 6) & 63] : "=";
      out += i + 2 < end ? B64_CHARS[n & 63] : "=";
    }
    parts.push(out);
  }
  return parts.join("");
}

export function utf8Decode(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i++];
    let cp: number;
    if (b < 0x80) cp = b;
    else if (b >= 0xc0 && b < 0xe0) cp = ((b & 0x1f) << 6) | (bytes[i++] & 0x3f);
    else if (b >= 0xe0 && b < 0xf0) cp = ((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    else if (b >= 0xf0) {
      cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    } else cp = 0xfffd;
    out += String.fromCodePoint(cp);
  }
  return out;
}

function latin1(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
}

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export function isPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((b, i) => bytes[i] === b);
}

/** Returns the uncompressed text chunks (tEXt, and iTXt without compression) of a PNG. */
export function readPngTextChunks(bytes: Uint8Array): Record<string, string> {
  if (!isPng(bytes)) throw new Error("Not a PNG file");
  const chunks: Record<string, string> = {};
  let pos = 8;
  while (pos + 8 <= bytes.length) {
    const length = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
    const type = latin1(bytes.subarray(pos + 4, pos + 8));
    const data = bytes.subarray(pos + 8, pos + 8 + length);
    if (type === "tEXt") {
      const zero = data.indexOf(0);
      if (zero > 0) chunks[latin1(data.subarray(0, zero))] = latin1(data.subarray(zero + 1));
    } else if (type === "iTXt") {
      const zero = data.indexOf(0);
      if (zero > 0 && data[zero + 1] === 0) {
        // keyword \0 compressionFlag compressionMethod languageTag \0 translatedKeyword \0 text
        let p = zero + 3;
        p = data.indexOf(0, p) + 1;
        p = data.indexOf(0, p) + 1;
        if (p > 0) chunks[latin1(data.subarray(0, zero))] = utf8Decode(data.subarray(p));
      }
    } else if (type === "IEND") {
      break;
    }
    pos += 12 + length;
  }
  return chunks;
}

// --- Parsing ---------------------------------------------------------------------

type Json = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strArray = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Normalises a V1, V2 or V3 card object. Throws if it does not look like a card. */
export function parseCardJson(raw: unknown): CharacterCard {
  if (!raw || typeof raw !== "object") throw new Error("Invalid character card");
  const obj = raw as Json;
  const specName = str(obj.spec);
  let spec: CharacterCard["spec"] = "v1";
  let data: Json = obj;
  if (specName === "chara_card_v3") {
    spec = "v3";
    data = (obj.data as Json) ?? {};
  } else if (specName === "chara_card_v2" || (obj.data && typeof obj.data === "object" && "name" in (obj.data as Json))) {
    spec = "v2";
    data = (obj.data as Json) ?? {};
  }
  const name = str(data.name).trim() || str(obj.char_name).trim();
  if (!name) throw new Error("The character card has no name");

  const bookRaw = (data.character_book as Json | undefined)?.entries;
  const book = Array.isArray(bookRaw)
    ? bookRaw
        .filter((e): e is Json => !!e && typeof e === "object")
        .map((e): CardBookEntry => {
          // v0.5: advanced World Info fields (secondary keys with AND/NOT logic, timers…).
          const lore = fromSillyTavernEntry(e, "card");
          const wi: CardBookAdvanced = {};
          if (lore) {
            for (const k of WI_FIELDS) if (lore[k] !== undefined) (wi as Record<string, unknown>)[k] = lore[k];
          }
          return {
            name: str(e.name) || str(e.comment),
            keys: wi.secondaryKeys ? strArray(e.keys) : [...strArray(e.keys), ...strArray(e.secondary_keys)],
            content: str(e.content),
            enabled: e.enabled !== false,
            constant: e.constant === true,
            priority: typeof e.priority === "number" ? e.priority : typeof e.insertion_order === "number" ? e.insertion_order : 50,
            ...(Object.keys(wi).length > 0 ? { wi } : {}),
          };
        })
        .filter((e) => e.content.trim())
    : [];

  return {
    id: makeId("card_"),
    spec,
    name: name.slice(0, 100),
    nickname: str(data.nickname) || undefined,
    description: str(data.description) || str(obj.char_persona),
    personality: str(data.personality),
    scenario: str(data.scenario) || str(obj.world_scenario),
    firstMessage: str(data.first_mes) || str(obj.char_greeting),
    creator: str(data.creator) || undefined,
    tags: strArray(data.tags),
    book,
    importedAt: Date.now(),
    mesExample: str(data.mes_example) || str(obj.example_dialogue) || undefined,
    alternateGreetings: strArray(data.alternate_greetings).length ? strArray(data.alternate_greetings) : undefined,
    systemPrompt: str(data.system_prompt) || undefined,
    postHistoryInstructions: str(data.post_history_instructions) || undefined,
    creatorNotes: str(data.creator_notes) || undefined,
    characterVersion: str(data.character_version) || undefined,
    extensions: data.extensions && typeof data.extensions === "object" ? (data.extensions as Record<string, unknown>) : undefined,
  };
}

const WI_FIELDS = ["secondaryKeys", "selectiveLogic", "probability", "sticky", "cooldown", "position", "group", "groupWeight", "excludeRecursion", "preventRecursion"] as const;

/** Parses a card file: PNG (chara/ccv3 chunk) or JSON text. */
export function parseCardFile(bytes: Uint8Array): CharacterCard {
  if (isPng(bytes)) {
    const chunks = readPngTextChunks(bytes);
    const payload = chunks.ccv3 ?? chunks.chara;
    if (!payload) throw new Error("This PNG has no character card data (chara/ccv3)");
    const text = utf8Decode(base64ToBytes(payload));
    return parseCardJson(JSON.parse(text));
  }
  let text = utf8Decode(bytes);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return parseCardJson(JSON.parse(text));
}

// --- Using a card in the game ------------------------------------------------------

/** Replaces {{char}} / {{user}} (and <BOT>/<USER>) placeholders. */
export function fillPlaceholders(text: string, charName: string, userName: string): string {
  return text
    .replace(/\{\{char\}\}|<BOT>/gi, charName)
    .replace(/\{\{user\}\}|<USER>/gi, userName || "you");
}

/** Gender used for a card when the card does not make it obvious. */
export const DEFAULT_CARD_GENDER: Gender = "male";

/**
 * Engine traits for a card, chosen automatically (no questions asked): race is always
 * "human" and gender is inferred only when the card is clearly one or the other.
 * These enums are never sent to the model for card characters (Waidrin only uses them
 * to *generate* a protagonist, which a card skips); the card's description, which goes
 * into the biography, is what defines the character, including another race/species.
 */
export function cardEngineTraits(card: CharacterCard): { gender: Gender; race: Race } {
  const text = normalizeForMatch([card.tags.join(" "), card.description.slice(0, 1500), card.personality].join(" "));
  const female = (text.match(/\b(female|woman|girl|she|her|mujer|chica|ella)\b/g) ?? []).length;
  const male = (text.match(/\b(male|man|boy|he|his|him|hombre|chico)\b/g) ?? []).length;
  let gender = DEFAULT_CARD_GENDER;
  if (female >= 2 && female >= male * 2) gender = "female";
  else if (male >= 2 && male >= female * 2) gender = "male";
  return { gender, race: "human" };
}

function clip(text: string, max: number): string {
  const t = text.trim().replace(/\n{3,}/g, "\n\n");
  return t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/** Converts a card into a Waidrin character (biography ≤ 2000 chars, as the engine requires). */
export function cardToCharacter(card: CharacterCard, userName = ""): RawCharacter {
  const { gender, race } = cardEngineTraits(card);
  const fill = (t: string) => fillPlaceholders(t, card.name, userName);
  const parts = [fill(card.description), card.personality ? `Personality: ${fill(card.personality)}` : ""].filter((p) => p.trim());
  const biography = clip(parts.join("\n\n") || card.name, 2000);
  return { name: clip(card.name, 100), gender, race, biography };
}

/** Lorebook entries for a card: the character itself + its embedded character book. */
export function cardToLoreEntries(card: CharacterCard, userName = ""): LoreEntry[] {
  const fill = (t: string) => fillPlaceholders(t, card.name, userName);
  const firstName = card.name.split(" ")[0];
  const entries: LoreEntry[] = [];
  const body = [fill(card.description), card.personality && `Personality: ${fill(card.personality)}`, card.scenario && `Scenario: ${fill(card.scenario)}`]
    .filter(Boolean)
    .join("\n");
  if (body.trim()) {
    entries.push(
      newEntry({
        title: card.name,
        keywords: [card.name, firstName, ...(card.nickname ? [card.nickname] : [])],
        content: clip(body, 3000),
        relevance: 70,
        source: "card",
      }),
    );
  }
  for (const [i, b] of card.book.entries()) {
    entries.push(
      newEntry({
        title: b.name || b.keys[0] || `${card.name} #${i + 1}`,
        keywords: b.keys,
        content: clip(fill(b.content), 3000),
        relevance: Math.max(0, Math.min(100, b.priority)),
        enabled: b.enabled,
        constant: b.constant,
        source: "card",
        ...(b.wi ?? {}),
      }),
    );
  }
  return entries;
}
