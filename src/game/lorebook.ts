// SPDX-License-Identifier: AGPL-3.0-or-later
// Smart lorebook: entries are activated by keywords found in the recent story and the
// player's action, ranked by relevance + matches, and injected within a token budget.

import { approxTokens, countKeywordHits, makeId, normalizeForMatch, truncateToTokens } from "./text";
import type { LoreEntry, LoreSource } from "./types";

export interface ScoredEntry {
  entry: LoreEntry;
  hits: number;
  score: number;
}

/** Entries whose keywords appear in `scanText` (or that are constant), best first. */
export function findActiveEntries(entries: LoreEntry[], scanText: string): ScoredEntry[] {
  const haystack = normalizeForMatch(scanText);
  const scored: ScoredEntry[] = [];
  for (const entry of entries) {
    if (!entry.enabled || !entry.content.trim()) continue;
    const hits = entry.keywords.reduce((sum, kw) => sum + countKeywordHits(haystack, kw), 0);
    if (hits === 0 && !entry.constant) continue;
    const score = (entry.constant ? 1000 : 0) + clampRelevance(entry.relevance) + 15 * Math.min(hits, 4);
    scored.push({ entry, hits, score });
  }
  return scored.sort((a, b) => b.score - a.score || b.entry.updatedAt - a.entry.updatedAt);
}

export function formatEntry(entry: LoreEntry): string {
  return `[${entry.title}] ${entry.content.trim().replace(/\n{2,}/g, "\n")}`;
}

/** Greedy selection of the best entries that fit in `budget` tokens. */
export function selectWithinBudget(scored: ScoredEntry[], budget: number): { selected: ScoredEntry[]; tokens: number } {
  const selected: ScoredEntry[] = [];
  let tokens = 0;
  for (const s of scored) {
    const cost = approxTokens(formatEntry(s.entry)) + 1;
    if (tokens + cost > budget) {
      // A single huge entry can still go in, truncated, if nothing was selected yet.
      if (selected.length === 0 && budget > 50) {
        selected.push({ ...s, entry: { ...s.entry, content: truncateToTokens(s.entry.content, budget - 20) } });
        tokens = budget;
        break;
      }
      continue;
    }
    selected.push(s);
    tokens += cost;
  }
  return { selected, tokens };
}

export function clampRelevance(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 50;
}

export function cleanKeywords(keywords: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of keywords) {
    const kw = raw.trim();
    const key = normalizeForMatch(kw);
    if (kw && !seen.has(key)) {
      seen.add(key);
      out.push(kw);
    }
  }
  return out;
}

export function parseKeywordList(text: string): string[] {
  return cleanKeywords(text.split(/[,;\n]/));
}

export function newEntry(partial: Partial<LoreEntry> & { title: string; source?: LoreSource }): LoreEntry {
  return {
    id: makeId("lore_"),
    content: "",
    enabled: true,
    constant: false,
    source: "user",
    updatedAt: Date.now(),
    ...partial,
    keywords: cleanKeywords(partial.keywords ?? []),
    relevance: clampRelevance(partial.relevance ?? 50),
  };
}

/**
 * Inserts or updates an entry matched by title (case/accent-insensitive). Updated
 * entries keep their ID, user edits to `enabled`/`constant`, and merge keywords.
 */
export function upsertEntry(entries: LoreEntry[], incoming: LoreEntry): LoreEntry[] {
  const key = normalizeForMatch(incoming.title.trim());
  const index = entries.findIndex((e) => normalizeForMatch(e.title.trim()) === key);
  if (index < 0) return [...entries, incoming];
  const existing = entries[index];
  const merged: LoreEntry = {
    ...existing,
    content: incoming.content || existing.content,
    keywords: cleanKeywords([...existing.keywords, ...incoming.keywords]),
    relevance: Math.max(existing.relevance, incoming.relevance),
    updatedAt: Date.now(),
  };
  const next = [...entries];
  next[index] = merged;
  return next;
}
