// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6 lorebook editor helpers (pure): search + filters, bulk edits, duplicate, merge and a
// preview of what a text would activate (with the real World Info rules, without timers).

import { cleanKeywords } from "./lorebook";
import { makeId, normalizeForMatch } from "./text";
import type { LoreEntry, LoreSource } from "./types";
import { type ActiveLore, activateLore } from "./worldInfo";

export type LoreFilter = "all" | "enabled" | "disabled" | "constant" | "active" | "advanced";

export interface LoreQuery {
  text: string;
  filter: LoreFilter;
  source: LoreSource | "any";
}

const isAdvanced = (e: LoreEntry) =>
  !!(e.secondaryKeys?.length || (e.probability ?? 100) < 100 || e.sticky || e.cooldown || e.group || (e.position && e.position !== "after") || e.keywords.some((k) => k.startsWith("/")));

export function filterLore(entries: LoreEntry[], q: LoreQuery, active: Set<string> = new Set()): LoreEntry[] {
  const text = normalizeForMatch(q.text.trim());
  return entries.filter((e) => {
    if (q.source !== "any" && e.source !== q.source) return false;
    if (q.filter === "enabled" && !e.enabled) return false;
    if (q.filter === "disabled" && e.enabled) return false;
    if (q.filter === "constant" && !e.constant) return false;
    if (q.filter === "active" && !active.has(e.id)) return false;
    if (q.filter === "advanced" && !isAdvanced(e)) return false;
    return !text || normalizeForMatch(`${e.title} ${e.keywords.join(" ")} ${e.content} ${e.group ?? ""}`).includes(text);
  });
}

export type BulkAction = { kind: "enable" } | { kind: "disable" } | { kind: "delete" } | { kind: "constant"; value: boolean } | { kind: "relevance"; value: number } | { kind: "addKeyword"; value: string };

export function bulkEdit(entries: LoreEntry[], ids: Set<string>, action: BulkAction, now = Date.now()): LoreEntry[] {
  if (action.kind === "delete") return entries.filter((e) => !ids.has(e.id));
  return entries.map((e) => {
    if (!ids.has(e.id)) return e;
    const patch: Partial<LoreEntry> =
      action.kind === "enable"
        ? { enabled: true }
        : action.kind === "disable"
          ? { enabled: false }
          : action.kind === "constant"
            ? { constant: action.value }
            : action.kind === "relevance"
              ? { relevance: Math.max(0, Math.min(100, Math.round(action.value))) }
              : { keywords: cleanKeywords([...e.keywords, action.value]) };
    return { ...e, ...patch, updatedAt: now };
  });
}

/** A copy right after the original ("Title (copy)", new id). */
export function duplicateEntry(entries: LoreEntry[], id: string, copySuffix = " (copy)", now = Date.now()): { entries: LoreEntry[]; copy: LoreEntry | null } {
  const i = entries.findIndex((e) => e.id === id);
  if (i < 0) return { entries, copy: null };
  const copy: LoreEntry = { ...structuredCloneSafe(entries[i]), id: makeId("lore_"), title: `${entries[i].title}${copySuffix}`, source: "user", updatedAt: now };
  return { entries: [...entries.slice(0, i + 1), copy, ...entries.slice(i + 1)], copy };
}

function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/**
 * Merges the selected entries into the first one (in list order): keywords and secondary
 * keys united, contents joined without repeating paragraphs, highest relevance, constant if
 * any was, enabled if any was. The others are removed.
 */
export function mergeEntries(entries: LoreEntry[], ids: Set<string>, now = Date.now()): { entries: LoreEntry[]; merged: LoreEntry | null } {
  const picked = entries.filter((e) => ids.has(e.id));
  if (picked.length < 2) return { entries, merged: null };
  const [base, ...rest] = picked;
  const seen = new Set<string>();
  const paragraphs: string[] = [];
  for (const e of picked) {
    for (const p of e.content.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean)) {
      const key = normalizeForMatch(p);
      if (!seen.has(key)) {
        seen.add(key);
        paragraphs.push(p);
      }
    }
  }
  const secondary = cleanKeywords(picked.flatMap((e) => e.secondaryKeys ?? []));
  const merged: LoreEntry = {
    ...base,
    keywords: cleanKeywords(picked.flatMap((e) => e.keywords)),
    ...(secondary.length ? { secondaryKeys: secondary } : {}),
    content: paragraphs.join("\n\n"),
    relevance: Math.max(...picked.map((e) => e.relevance)),
    constant: picked.some((e) => e.constant),
    enabled: picked.some((e) => e.enabled),
    updatedAt: now,
  };
  const drop = new Set(rest.map((e) => e.id));
  return { entries: entries.filter((e) => !drop.has(e.id)).map((e) => (e.id === base.id ? merged : e)), merged };
}

/** What `text` would activate now (no timers, no probability rolls: every match counts). */
export function previewActivation(entries: LoreEntry[], text: string, recursionDepth = 2): ActiveLore[] {
  return activateLore(entries, text, { turn: 0, timers: {}, recursionDepth, random: () => 0 }).active;
}
