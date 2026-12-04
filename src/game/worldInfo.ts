// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 advanced World Info on top of the Phase 2 lorebook (pure):
// - keys can be regular expressions ("/dragon(s)?/i"), matched on the raw text;
// - secondary keys with AND ANY / AND ALL / NOT ANY / NOT ALL logic (SillyTavern's);
// - recursion: the content of activated entries can activate others, up to a depth;
// - probability, sticky and cooldown (in turns), inclusion groups (one per group, by weight);
// - insertion position: before / after the memory layers, or at the end of the instructions.
// Random choices are seeded by turn + entry, so every prompt of one turn agrees.
// Import / export of SillyTavern World Info JSON and V2/V3 character_book entries.

import { clampRelevance, cleanKeywords, newEntry, type ScoredEntry } from "./lorebook";
import { countKeywordHits, normalizeForMatch } from "./text";
import type { LoreEntry, LorePosition, LoreTimer, SelectiveLogic } from "./types";

const REGEX_KEY = /^\/(.+)\/([gimsuy]*)$/s;

/** Hits of one key: a regex ("/…/flags") on the raw text, or a whole-word keyword. */
export function keyHits(key: string, raw: string, normalized: string): number {
  const m = REGEX_KEY.exec(key.trim());
  if (m) {
    try {
      const re = new RegExp(m[1], m[2].includes("g") ? m[2] : `${m[2]}g`);
      return [...raw.matchAll(re)].length;
    } catch {
      return 0; // invalid regex: never matches
    }
  }
  return countKeywordHits(normalized, key);
}

/** Primary hits, or 0 when the secondary-key logic rejects the entry. */
export function entryHits(entry: LoreEntry, raw: string, normalized = normalizeForMatch(raw)): number {
  const hits = entry.keywords.reduce((sum, k) => sum + keyHits(k, raw, normalized), 0);
  if (hits === 0) return 0;
  const secondary = (entry.secondaryKeys ?? []).filter((k) => k.trim());
  if (secondary.length === 0) return hits;
  const matched = secondary.filter((k) => keyHits(k, raw, normalized) > 0).length;
  const logic: SelectiveLogic = entry.selectiveLogic ?? "andAny";
  const ok =
    logic === "andAny" ? matched > 0 : logic === "andAll" ? matched === secondary.length : logic === "notAny" ? matched === 0 : matched < secondary.length;
  return ok ? hits : 0;
}

/** Deterministic 0..1 from a string (FNV-1a), so a turn's prompts agree on random rolls. */
export function seededRandom(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) % 100000) / 100000;
}

export interface ActivationOptions {
  turn: number;
  timers?: Record<string, LoreTimer>;
  recursionDepth?: number;
  /** Override for tests; defaults to seededRandom. */
  random?: (seed: string) => number;
}

export interface ActiveLore extends ScoredEntry {
  /** 0 = from the story text, 1+ = activated by other entries, -1 = constant, -2 = sticky. */
  depth: number;
}

export interface ActivationResult {
  active: ActiveLore[];
  timers: Record<string, LoreTimer>;
}

const score = (entry: LoreEntry, hits: number) => (entry.constant ? 1000 : 0) + clampRelevance(entry.relevance) + 15 * Math.min(hits, 4);

/** Decides which entries are active this turn. Pure; returns the updated timers. */
export function activateLore(entries: LoreEntry[], scanText: string, opts: ActivationOptions): ActivationResult {
  const { turn } = opts;
  const rand = opts.random ?? seededRandom;
  const timers: Record<string, LoreTimer> = { ...(opts.timers ?? {}) };
  const candidates = entries.filter((e) => e.enabled && e.content.trim());
  const chosen = new Map<string, ActiveLore>();
  const add = (entry: LoreEntry, hits: number, depth: number) => {
    if (!chosen.has(entry.id)) chosen.set(entry.id, { entry, hits, score: score(entry, hits), depth });
  };
  const passes = (entry: LoreEntry) => {
    const p = entry.probability ?? 100;
    return p >= 100 || rand(`${turn}:${entry.id}`) * 100 < Math.max(0, p);
  };
  const blocked = (entry: LoreEntry) => {
    const t = timers[entry.id];
    if (!t || t.lastTurn === turn) return false;
    return turn > t.stickyUntil && turn < t.cooldownUntil;
  };

  for (const entry of candidates) {
    const t = timers[entry.id];
    if (t && (t.lastTurn === turn || turn <= t.stickyUntil)) add(entry, 0, -2); // sticky, or already decided this turn
    else if (entry.constant && !blocked(entry)) add(entry, 0, -1);
  }

  const raw0 = scanText;
  let frontier = candidates.filter((e) => !chosen.has(e.id) && !blocked(e) && entryHits(e, raw0) > 0 && passes(e));
  for (const e of frontier) add(e, entryHits(e, raw0), 0);
  const maxDepth = Math.max(0, opts.recursionDepth ?? 0);
  for (let depth = 1; depth <= maxDepth && frontier.length > 0; depth++) {
    const text = frontier
      .filter((e) => !e.preventRecursion)
      .map((e) => e.content)
      .join("\n");
    if (!text.trim()) break;
    const next = candidates.filter((e) => !chosen.has(e.id) && !e.excludeRecursion && !blocked(e) && entryHits(e, text) > 0 && passes(e));
    for (const e of next) add(e, entryHits(e, text), depth);
    frontier = next;
  }

  // Inclusion groups: keep one entry per group (a sticky one if any, else weighted random).
  const byGroup = new Map<string, ActiveLore[]>();
  for (const a of chosen.values()) {
    const g = a.entry.group?.trim();
    if (g) byGroup.set(g, [...(byGroup.get(g) ?? []), a]);
  }
  for (const [g, members] of byGroup) {
    if (members.length < 2) continue;
    let keep = members.find((m) => m.depth === -2);
    if (!keep) {
      const weights = members.map((m) => Math.max(0, m.entry.groupWeight ?? 100));
      const total = weights.reduce((a, b) => a + b, 0) || members.length;
      let r = rand(`${turn}:group:${g}`) * total;
      keep = members[members.length - 1];
      for (let i = 0; i < members.length; i++) {
        r -= weights[i] || (total === members.length ? 1 : 0);
        if (r < 0) {
          keep = members[i];
          break;
        }
      }
    }
    for (const m of members) if (m !== keep) chosen.delete(m.entry.id);
  }

  for (const a of chosen.values()) {
    const prev = timers[a.entry.id];
    if (prev?.lastTurn === turn || (prev && turn <= prev.stickyUntil && a.depth === -2)) continue;
    const sticky = Math.max(0, Math.round(a.entry.sticky ?? 0));
    const cooldown = Math.max(0, Math.round(a.entry.cooldown ?? 0));
    if (sticky === 0 && cooldown === 0) continue;
    const stickyUntil = sticky > 0 ? turn + sticky : turn;
    timers[a.entry.id] = { lastTurn: turn, stickyUntil, cooldownUntil: cooldown > 0 ? stickyUntil + cooldown + 1 : 0 };
  }

  const active = [...chosen.values()].sort((a, b) => b.score - a.score || b.entry.updatedAt - a.entry.updatedAt);
  return { active, timers };
}

export function positionOf(entry: LoreEntry): LorePosition {
  return entry.position ?? "after";
}

// --- SillyTavern World Info / character_book ------------------------------------------

type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" ? v.split(",").map((x) => x.trim()) : [];

const ST_LOGIC: SelectiveLogic[] = ["andAny", "notAll", "notAny", "andAll"];

/** SillyTavern position number (0 before char, 1 after char, 2/3 author's note, 4 at depth…) or V2 name. */
function stPosition(v: unknown): LorePosition {
  if (v === "before_char" || v === 0) return "before";
  if (v === 4) return "end";
  return "after";
}

/** One SillyTavern World Info entry or V2/V3 character_book entry → LoreEntry. */
export function fromSillyTavernEntry(raw: Json, source: LoreEntry["source"] = "user"): LoreEntry | null {
  const ext = (raw.extensions as Json | undefined) ?? {};
  const content = str(raw.content);
  if (!content.trim()) return null;
  const keys = list(raw.key ?? raw.keys);
  const secondary = list(raw.keysecondary ?? raw.secondary_keys);
  const selective = raw.selective !== false;
  const logicIndex = num(raw.selectiveLogic ?? ext.selectiveLogic, 0);
  const useProbability = raw.useProbability ?? ext.useProbability;
  const probability = num(raw.probability ?? ext.probability, 100);
  const order = num(raw.order ?? raw.insertion_order ?? raw.priority, 50);
  const entry = newEntry({
    title: str(raw.comment) || str(raw.name) || keys[0] || "Entry",
    keywords: keys,
    content,
    relevance: clampRelevance(order > 100 ? 100 : order),
    enabled: raw.disable !== true && raw.enabled !== false,
    constant: raw.constant === true,
    source,
  });
  if (selective && secondary.length > 0) {
    entry.secondaryKeys = cleanKeywords(secondary);
    entry.selectiveLogic = ST_LOGIC[logicIndex] ?? "andAny";
  }
  if (useProbability !== false && probability < 100) entry.probability = Math.max(0, probability);
  const sticky = num(raw.sticky ?? ext.sticky, 0);
  const cooldown = num(raw.cooldown ?? ext.cooldown, 0);
  if (sticky > 0) entry.sticky = sticky;
  if (cooldown > 0) entry.cooldown = cooldown;
  // character_book keeps the exact SillyTavern position number in extensions (the top-level one is only before/after).
  const position = typeof ext.position === "number" ? stPosition(ext.position) : stPosition(raw.position);
  if (position !== "after") entry.position = position;
  const group = str(raw.group ?? ext.group).trim();
  if (group) {
    entry.group = group;
    entry.groupWeight = num(raw.groupWeight ?? ext.group_weight ?? ext.groupWeight, 100);
  }
  if ((raw.excludeRecursion ?? ext.exclude_recursion) === true) entry.excludeRecursion = true;
  if ((raw.preventRecursion ?? ext.prevent_recursion) === true) entry.preventRecursion = true;
  return entry;
}

/** A SillyTavern World Info file ({entries: {...}}), a bare array or a character_book. */
export function parseWorldInfo(input: unknown): LoreEntry[] {
  const raw = typeof input === "string" ? JSON.parse(input) : input;
  if (!raw || typeof raw !== "object") throw new Error("Not a World Info / lorebook file");
  const obj = raw as Json;
  const container = (obj.data as Json | undefined)?.character_book ?? obj.character_book ?? obj;
  const entries = Array.isArray(container) ? container : (container as Json).entries;
  const values = Array.isArray(entries) ? entries : entries && typeof entries === "object" ? Object.values(entries as Json) : null;
  if (!values) throw new Error("Not a World Info / lorebook file (no entries)");
  return values.filter((e): e is Json => !!e && typeof e === "object").map((e) => fromSillyTavernEntry(e)).filter((e): e is LoreEntry => e !== null);
}

/** Lorebook → SillyTavern World Info JSON (importable in SillyTavern and back here). */
export function toSillyTavernWorldInfo(entries: LoreEntry[]): Json {
  const out: Json = {};
  entries.forEach((e, uid) => {
    out[String(uid)] = {
      uid,
      key: e.keywords,
      keysecondary: e.secondaryKeys ?? [],
      comment: e.title,
      content: e.content,
      constant: e.constant,
      selective: (e.secondaryKeys ?? []).length > 0,
      selectiveLogic: Math.max(0, ST_LOGIC.indexOf(e.selectiveLogic ?? "andAny")),
      order: e.relevance,
      position: e.position === "before" ? 0 : e.position === "end" ? 4 : 1,
      depth: 0,
      disable: !e.enabled,
      probability: e.probability ?? 100,
      useProbability: true,
      group: e.group ?? "",
      groupWeight: e.groupWeight ?? 100,
      sticky: e.sticky ?? 0,
      cooldown: e.cooldown ?? 0,
      excludeRecursion: e.excludeRecursion ?? false,
      preventRecursion: e.preventRecursion ?? false,
    };
  });
  return { entries: out };
}

/** V2/V3 character_book entry (for card export). */
export function toCharacterBookEntry(e: LoreEntry, id: number): Json {
  return {
    id,
    keys: e.keywords,
    secondary_keys: e.secondaryKeys ?? [],
    selective: (e.secondaryKeys ?? []).length > 0,
    comment: e.title,
    name: e.title,
    content: e.content,
    constant: e.constant,
    enabled: e.enabled,
    insertion_order: e.relevance,
    priority: e.relevance,
    position: e.position === "before" ? "before_char" : "after_char",
    extensions: {
      selectiveLogic: Math.max(0, ST_LOGIC.indexOf(e.selectiveLogic ?? "andAny")),
      probability: e.probability ?? 100,
      useProbability: true,
      group: e.group ?? "",
      group_weight: e.groupWeight ?? 100,
      sticky: e.sticky ?? 0,
      cooldown: e.cooldown ?? 0,
      exclude_recursion: e.excludeRecursion ?? false,
      prevent_recursion: e.preventRecursion ?? false,
      position: e.position === "before" ? 0 : e.position === "end" ? 4 : 1,
    },
  };
}
