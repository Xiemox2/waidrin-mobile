// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1 persistent Chat / Agent memory (pure logic), shared by every chat:
// - user memory: short facts about the user (name, preferences, life facts);
// - character memory: per card (by name), what happened with that character / the relationship.
// The model extracts facts every N messages (short JSON constrained by a schema → a grammar
// on llama.rn, so 1B models cope); facts are deduplicated and the relevant ones are injected
// into the system prompt within a token budget (keyword matching like the lorebook, plus
// pinned and recent facts).

export interface MemoryFact {
  id: string;
  text: string;
  /** When it was learned / last confirmed. */
  at: number;
  /** Chat it came from ("" = typed by the user). */
  chatId: string;
  pinned?: boolean;
}

export interface CharacterMemory {
  name: string;
  facts: MemoryFact[];
}

export interface ChatMemoryData {
  version: 1;
  user: MemoryFact[];
  /** Key: folded character name. */
  characters: Record<string, CharacterMemory>;
}

export interface ChatMemorySettings {
  enabled: boolean;
  /** Extract facts automatically. */
  autoExtract: boolean;
  /** Every N new messages (user + replies). */
  every: number;
  /** Token budget of the injected memory. */
  budget: number;
}

export const DEFAULT_CHAT_MEMORY_SETTINGS: ChatMemorySettings = { enabled: true, autoExtract: true, every: 6, budget: 350 };
export const MAX_FACTS = 80;
export const MAX_FACT_CHARS = 160;

export const emptyChatMemory = (): ChatMemoryData => ({ version: 1, user: [], characters: {} });

export const foldKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/[áàä]/g, "a")
    .replace(/[éèë]/g, "e")
    .replace(/[íìï]/g, "i")
    .replace(/[óòö]/g, "o")
    .replace(/[úùü]/g, "u")
    .replace(/ñ/g, "n")
    .replace(/\s+/g, " ")
    .trim();

const words = (s: string) => new Set(foldKey(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2));

/** Word-set similarity (Jaccard) of two facts. */
export function similarity(a: string, b: string): number {
  const A = words(a);
  const B = words(b);
  if (A.size === 0 || B.size === 0) return foldKey(a) === foldKey(b) ? 1 : 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

export function cleanFact(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/^[-*•\d.)\s]+/, "")
    .trim()
    .slice(0, MAX_FACT_CHARS);
}

let seq = 0;
const newId = (now: number) => `f_${now.toString(36)}_${(seq++).toString(36)}`;

/**
 * Adds facts, skipping empty / near-duplicate ones (similarity ≥ 0.75 refreshes the old
 * fact's date instead, and a longer restatement replaces it). Keeps the newest MAX_FACTS,
 * pinned ones first. Returns the new list and how many were added.
 */
export function addFacts(list: MemoryFact[], texts: string[], chatId: string, now: number): { facts: MemoryFact[]; added: number } {
  let facts = [...list];
  let added = 0;
  for (const raw of texts) {
    const text = cleanFact(raw);
    if (text.length < 4) continue;
    const i = facts.findIndex((f) => similarity(f.text, text) >= 0.75);
    if (i >= 0) {
      const old = facts[i];
      facts[i] = { ...old, at: now, text: text.length > old.text.length + 10 ? text : old.text };
      continue;
    }
    facts.push({ id: newId(now), text, at: now, chatId });
    added++;
  }
  if (facts.length > MAX_FACTS) {
    const pinned = facts.filter((f) => f.pinned);
    const rest = facts.filter((f) => !f.pinned).sort((a, b) => b.at - a.at);
    facts = [...pinned, ...rest.slice(0, Math.max(0, MAX_FACTS - pinned.length))];
  }
  return { facts, added };
}

/** Removes near-duplicates inside a list (keeps the newer / pinned one). */
export function dedupeFacts(list: MemoryFact[]): MemoryFact[] {
  const out: MemoryFact[] = [];
  for (const f of [...list].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.at - a.at)) {
    if (!out.some((o) => similarity(o.text, f.text) >= 0.75)) out.push(f);
  }
  return out.sort((a, b) => a.at - b.at);
}

const tokens = (s: string) => Math.ceil(s.length / 3.5);

/**
 * Picks facts for the prompt: pinned first, then by keyword overlap with `context`
 * (recent messages), then by recency, until `budget` tokens.
 */
export function selectFacts(list: MemoryFact[], context: string, budget: number): MemoryFact[] {
  const ctx = words(context);
  const scored = list.map((f, i) => {
    let overlap = 0;
    for (const w of words(f.text)) if (ctx.has(w)) overlap++;
    return { f, score: (f.pinned ? 1000 : 0) + overlap * 10 + i / Math.max(1, list.length) };
  });
  scored.sort((a, b) => b.score - a.score);
  const out: MemoryFact[] = [];
  let used = 0;
  for (const { f } of scored) {
    const cost = tokens(f.text) + 2;
    if (used + cost > budget) continue;
    out.push(f);
    used += cost;
  }
  return out;
}

/** Memory block for the system prompt ("" when there is nothing to say). */
export function memoryPrompt(
  mem: ChatMemoryData,
  opts: { userName: string; character?: string | null; context: string; budget: number },
): string {
  const charMem = opts.character ? mem.characters[foldKey(opts.character)] : undefined;
  const charBudget = charMem?.facts.length ? Math.floor(opts.budget / 2) : 0;
  const userFacts = selectFacts(mem.user, opts.context, opts.budget - charBudget);
  const charFacts = charMem ? selectFacts(charMem.facts, opts.context, charBudget) : [];
  if (userFacts.length === 0 && charFacts.length === 0) return "";
  const parts = ["LONG-TERM MEMORY (from earlier chats; use it naturally, do not recite it):"];
  if (userFacts.length) parts.push(`About ${opts.userName || "the user"}:\n${userFacts.map((f) => `- ${f.text}`).join("\n")}`);
  if (charFacts.length) parts.push(`Between ${opts.userName || "the user"} and ${charMem?.name}:\n${charFacts.map((f) => `- ${f.text}`).join("\n")}`);
  return parts.join("\n");
}

/** Schema of the extraction answer (small: ≤ 4 short facts per list). */
export const EXTRACTION_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    user: { type: "array", maxItems: 4, items: { type: "string", maxLength: MAX_FACT_CHARS } },
    character: { type: "array", maxItems: 4, items: { type: "string", maxLength: MAX_FACT_CHARS } },
  },
  required: ["user", "character"],
};

/** Short extraction prompt (fits 1B models). */
export function extractionPrompt(opts: {
  userName: string;
  character?: string | null;
  transcript: string;
  known: string[];
}): { system: string; user: string } {
  const who = opts.userName || "the user";
  const system = `You extract long-term memories from a chat. Reply with JSON only: {"user": [...], "character": [...]}.
- "user": durable facts about ${who} (name, preferences, life, plans). Not about the story's fiction unless ${who} states it about themselves.
- "character": ${opts.character ? `important things that happened between ${who} and ${opts.character}, and how their relationship is` : "leave empty"}.
Each fact: one short sentence in the chat's language, max 20 words. Only new, important facts; [] if none. Never include secrets like passwords.`;
  const known = opts.known.length ? `Already known (do not repeat):\n${opts.known.slice(-20).map((k) => `- ${k}`).join("\n")}\n\n` : "";
  return { system, user: `${known}Chat:\n${opts.transcript}` };
}

/** Parses the extraction answer leniently. */
export function parseExtraction(value: unknown): { user: string[]; character: string[] } {
  let v = value;
  if (typeof v === "string") {
    const m = v.match(/\{[\s\S]*\}/);
    try {
      v = m ? JSON.parse(m[0]) : {};
    } catch {
      v = {};
    }
  }
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string").map(cleanFact).filter((s) => s.length >= 4).slice(0, 4) : []);
  return { user: list(o.user), character: list(o.character) };
}

/** True when `count` messages since the last extraction reach `every`. */
export const extractionDue = (messagesSince: number, every: number) => messagesSince >= Math.max(2, every);

/** Applies an extraction result to the memory. */
export function applyExtraction(
  mem: ChatMemoryData,
  result: { user: string[]; character: string[] },
  opts: { character?: string | null; chatId: string; now: number },
): { memory: ChatMemoryData; added: number } {
  const u = addFacts(mem.user, result.user, opts.chatId, opts.now);
  let characters = mem.characters;
  let addedChar = 0;
  if (opts.character && result.character.length) {
    const key = foldKey(opts.character);
    const prev = mem.characters[key] ?? { name: opts.character, facts: [] };
    const c = addFacts(prev.facts, result.character, opts.chatId, opts.now);
    characters = { ...mem.characters, [key]: { name: prev.name, facts: c.facts } };
    addedChar = c.added;
  }
  return { memory: { ...mem, user: u.facts, characters }, added: u.added + addedChar };
}

/** Merges an imported memory (ZIP / LAN sync) into ours, deduplicating. */
export function mergeChatMemory(ours: ChatMemoryData, theirs: unknown): ChatMemoryData {
  if (!theirs || typeof theirs !== "object") return ours;
  const t = theirs as Partial<ChatMemoryData>;
  const valid = (l: unknown): MemoryFact[] =>
    Array.isArray(l)
      ? l
          .filter((f) => f && typeof f.text === "string")
          .map((f) => ({ id: String(f.id ?? newId(Date.now())), text: cleanFact(f.text), at: Number(f.at) || 0, chatId: String(f.chatId ?? ""), pinned: !!f.pinned }))
      : [];
  const user = dedupeFacts([...ours.user, ...valid(t.user)]).slice(-MAX_FACTS);
  const characters = { ...ours.characters };
  for (const [key, c] of Object.entries(t.characters ?? {})) {
    if (!c || typeof c !== "object") continue;
    const k = foldKey(key);
    const prev = characters[k] ?? { name: String((c as CharacterMemory).name ?? key), facts: [] };
    characters[k] = { name: prev.name, facts: dedupeFacts([...prev.facts, ...valid((c as CharacterMemory).facts)]).slice(-MAX_FACTS) };
  }
  return { version: 1, user, characters };
}
