// SPDX-License-Identifier: AGPL-3.0-or-later
// Small text helpers shared by memory, lorebook and cards (pure, no React Native imports).

/** Same approximation as the Waidrin engine: ~3 characters per token. */
export function approxTokens(text: string): number {
  return Math.ceil((text ?? "").length / 3);
}

/**
 * Cuts `text` to roughly `maxTokens`. `keep: "start"` keeps the beginning,
 * `keep: "end"` keeps the most recent part (for chronological text). Cuts on a
 * paragraph / sentence / word boundary when possible.
 */
export function truncateToTokens(text: string, maxTokens: number, keep: "start" | "end" = "start"): string {
  if (maxTokens <= 0) return "";
  const maxChars = maxTokens * 3;
  if (text.length <= maxChars) return text;
  if (keep === "start") {
    const slice = text.slice(0, maxChars);
    const cut = Math.max(slice.lastIndexOf("\n\n"), slice.lastIndexOf(". "), slice.lastIndexOf(" "));
    return `${(cut > maxChars * 0.6 ? slice.slice(0, cut + 1) : slice).trimEnd()}…`;
  }
  const slice = text.slice(text.length - maxChars);
  const candidates = [slice.indexOf("\n\n"), slice.indexOf(". "), slice.indexOf(" ")].filter((i) => i >= 0);
  const cut = candidates.length > 0 ? Math.min(...candidates) : -1;
  return `…${(cut >= 0 && cut < maxChars * 0.4 ? slice.slice(cut + 1) : slice).trimStart()}`;
}

const ACCENTS: Record<string, string> = {
  á: "a", à: "a", ä: "a", â: "a", ã: "a", å: "a",
  é: "e", è: "e", ë: "e", ê: "e",
  í: "i", ì: "i", ï: "i", î: "i",
  ó: "o", ò: "o", ö: "o", ô: "o", õ: "o",
  ú: "u", ù: "u", ü: "u", û: "u",
  ñ: "n", ç: "c", ý: "y", ÿ: "y",
};

/** Lowercase and strip common Latin accents (does not rely on String.normalize, for Hermes). */
export function normalizeForMatch(text: string): string {
  const lower = (text ?? "").toLowerCase();
  let out = "";
  for (const ch of lower) out += ACCENTS[ch] ?? ch;
  return out;
}

function isWordChar(ch: string | undefined): boolean {
  if (!ch) return false;
  return /[a-z0-9_]/.test(ch) || ch.charCodeAt(0) > 127;
}

/** Counts whole-word (or whole-phrase) occurrences of `keyword` in already normalized `haystack`. */
export function countKeywordHits(haystack: string, keyword: string): number {
  const kw = normalizeForMatch(keyword.trim());
  if (!kw) return 0;
  let hits = 0;
  let from = 0;
  while (true) {
    const i = haystack.indexOf(kw, from);
    if (i < 0) break;
    if (!isWordChar(haystack[i - 1]) && !isWordChar(haystack[i + kw.length])) hits++;
    from = i + kw.length;
  }
  return hits;
}

/** Short unique-enough ID (no crypto needed). */
export function makeId(prefix = ""): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Picks likely proper names (capitalised words not at the start of a sentence) as
 * keywords, most frequent first. Used to give automatic lorebook entries keywords.
 */
export function extractKeywords(text: string, max = 5, exclude: string[] = []): string[] {
  const excluded = new Set(exclude.map(normalizeForMatch));
  const counts = new Map<string, number>();
  const re = /(^|[^.!?\n]\s)([A-ZÁÉÍÓÚÑÜ][a-záéíóúñü]{2,}(?:\s[A-ZÁÉÍÓÚÑÜ][a-záéíóúñü]{2,})?)/g;
  for (const m of text.replace(/\*\*/g, "").matchAll(re)) {
    const word = m[2];
    if (excluded.has(normalizeForMatch(word))) continue;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([w]) => w);
}
