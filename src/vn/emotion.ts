// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 Visual Novel helpers (pure): a small keyword emotion classifier (es + en) using
// SillyTavern's expression names, the sprite to show for an emotion, and paging a
// narration into dialogue-box pages with the speaking character.

import { GESTURES, type GestureName, parseAvatarTags, targetsCharacter } from "../avatar/tags";

/** SillyTavern's classify expressions (sprite packs are usually named like this). */
export const EXPRESSIONS = [
  "admiration", "amusement", "anger", "annoyance", "approval", "caring", "confusion", "curiosity", "desire", "disappointment",
  "disapproval", "disgust", "embarrassment", "excitement", "fear", "gratitude", "grief", "joy", "love", "nervousness",
  "neutral", "optimism", "pride", "realization", "relief", "remorse", "sadness", "surprise",
] as const;
export type Expression = (typeof EXPRESSIONS)[number];

// Word stems (accents removed, lower case). Matched at word starts.
const CUES: Partial<Record<Expression, string[]>> = {
  joy: ["smil", "laugh", "grin", "happy", "happi", "glad", "cheer", "delight", "sonri", "rie", "rio", "riendo", "feliz", "alegr", "content"],
  amusement: ["chuckl", "giggl", "smirk", "amus", "funny", "joke", "carcaj", "risit", "divert", "burl"],
  anger: ["angr", "anger", "furious", "fury", "rage", "snarl", "growl", "shout", "yell", "glare", "enoj", "enfad", "furi", "rabia", "grit", "ira", "furios"],
  annoyance: ["annoy", "irritat", "scoff", "roll her eyes", "rolls his eyes", "sigh", "molest", "fastid", "resopl", "suspir"],
  sadness: ["sad", "tear", "cry", "cries", "crying", "sob", "weep", "mourn", "triste", "llor", "lagrim", "solloz", "pena"],
  grief: ["grief", "griev", "duelo", "luto", "desconsol"],
  fear: ["fear", "afraid", "scare", "terrif", "trembl", "shiver", "panic", "dread", "miedo", "asust", "aterr", "tembl", "panico", "pavor"],
  nervousness: ["nervous", "anxious", "fidget", "stammer", "stutter", "hesitat", "nervios", "ansios", "titube", "tartamud", "inquiet"],
  surprise: ["surpris", "gasp", "shock", "astonish", "stunned", "wide-eyed", "sorpre", "asombr", "jade", "atonit", "boquiab"],
  disgust: ["disgust", "grimac", "revolt", "sicken", "asco", "repugn", "nause"],
  love: ["love", "adore", "kiss", "embrace", "tender", "amor", "te quiero", "beso", "abraz", "ternura", "carino"],
  embarrassment: ["blush", "embarrass", "flush", "sonroj", "verguenz", "avergonz", "ruboriz"],
  confusion: ["confus", "puzzl", "frown", "baffl", "perplex", "bewild", "confund", "descon", "frunc", "perplej"],
  curiosity: ["curious", "wonder", "intrigu", "tilts her head", "tilts his head", "curios", "intrig", "pregunt"],
  excitement: ["excit", "eager", "thrill", "enthusias", "emocion", "entusias", "ansia"],
  pride: ["proud", "pride", "smug", "orgull", "presum"],
  gratitude: ["thank", "grateful", "gracias", "agradec"],
  caring: ["comfort", "reassur", "gentl", "consol", "tranquiliz", "suavemente", "cuid"],
  relief: ["relie", "sigh of relief", "alivi"],
  remorse: ["sorry", "apolog", "regret", "lo siento", "perdon", "arrepent", "disculp"],
  disappointment: ["disappoint", "decepcion", "desilusion"],
  desire: ["desire", "longing", "crave", "deseo", "anhel"],
  realization: ["realiz", "understand", "of course", "se da cuenta", "comprend", "entend"],
};

export const fold = (t: string) =>
  t
    .toLowerCase()
    .replace(/[áàä]/g, "a")
    .replace(/[éèë]/g, "e")
    .replace(/[íìï]/g, "i")
    .replace(/[óòö]/g, "o")
    .replace(/[úùü]/g, "u")
    .replace(/ñ/g, "n");

/** Most likely expression of a passage (ties: the first cue found wins); "neutral" if none. */
export function classifyEmotion(text: string): Expression {
  const t = ` ${fold(text).replace(/[^a-z0-9' -]+/g, " ")} `;
  let best: Expression = "neutral";
  let bestScore = 0;
  for (const [expr, cues] of Object.entries(CUES) as [Expression, string[]][]) {
    let score = 0;
    for (const cue of cues) {
      let i = t.indexOf(` ${cue}`);
      while (i >= 0) {
        score++;
        i = t.indexOf(` ${cue}`, i + 1);
      }
    }
    if (score > bestScore) {
      best = expr;
      bestScore = score;
    }
  }
  return best;
}

const FALLBACK: Partial<Record<Expression, Expression[]>> = {
  amusement: ["joy", "excitement"],
  excitement: ["joy", "amusement"],
  optimism: ["joy"],
  approval: ["joy", "admiration"],
  admiration: ["love", "joy"],
  gratitude: ["joy", "caring"],
  caring: ["love", "joy"],
  love: ["caring", "joy", "desire"],
  desire: ["love"],
  pride: ["joy", "approval"],
  relief: ["joy"],
  annoyance: ["anger", "disapproval"],
  disapproval: ["annoyance", "anger"],
  disgust: ["disapproval", "anger"],
  anger: ["annoyance"],
  grief: ["sadness"],
  remorse: ["sadness", "embarrassment"],
  disappointment: ["sadness"],
  sadness: ["grief", "disappointment"],
  nervousness: ["fear", "embarrassment"],
  fear: ["nervousness", "surprise"],
  embarrassment: ["nervousness"],
  surprise: ["realization", "fear"],
  realization: ["surprise", "curiosity"],
  confusion: ["curiosity", "surprise"],
  curiosity: ["confusion"],
};

/** Sprite name to use among `available` (case-insensitive): exact, related, neutral, any. */
export function pickExpression(available: string[], emotion: string): string | null {
  if (available.length === 0) return null;
  const lower = new Map(available.map((a) => [a.toLowerCase(), a]));
  for (const name of [emotion, ...(FALLBACK[emotion as Expression] ?? []), "neutral", "default", "idle"]) {
    const hit = lower.get(name);
    if (hit) return hit;
  }
  return available[0];
}

export interface VnPage {
  text: string;
  /** Character speaking or acting in this page (one of the known names), if any. */
  speaker: string | null;
  /** Keyword-classifier emotion (the fallback). */
  emotion: Expression;
  /** v0.5.1: expression the model asked for with [expr:] (null = it gave none: use `emotion`). */
  expression: string | null;
  /** v0.5.1: gestures the model asked for ([anim:]) for the speaker, in this page. */
  gestures: GestureName[];
  /** Index of the page's first character in the tag-free narration (stable while streaming). */
  start: number;
}

function splitLong(paragraph: string, max: number): string[] {
  if (paragraph.length <= max) return [paragraph];
  const sentences = paragraph.match(/[^.!?…]+[.!?…]+["'»”]?\s*|[^.!?…]+$/g) ?? [paragraph];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (cur && (cur + s).length > max) {
      out.push(cur.trim());
      cur = "";
    }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * Narration → pages for the dialogue box. The speaker is the first known character named
 * in bold (**Name**, as Waidrin writes names) or, failing that, named in the page.
 * v0.5.1: the model's [expr:] / [anim:] tags are removed from the text and attached to the
 * page they were written in (an expression stays for that character until changed).
 */
export function buildVnPages(rawText: string, knownNames: string[], pageChars = 320): VnPage[] {
  const parsed = parseAvatarTags(rawText);
  const text = parsed.text;
  const names = knownNames.filter(Boolean).sort((a, b) => b.length - a.length);
  const findSpeaker = (raw: string): string | null => {
    const bold = [...raw.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1].trim().toLowerCase());
    for (const b of bold) {
      const n = names.find((x) => x.toLowerCase() === b || x.toLowerCase().split(" ")[0] === b);
      if (n) return n;
    }
    const plain = fold(raw);
    let first: { n: string; at: number } | null = null;
    for (const n of names) {
      const at = plain.indexOf(fold(n.split(" ")[0]));
      if (at >= 0 && (!first || at < first.at)) first = { n, at };
    }
    return first?.n ?? null;
  };
  const pages: VnPage[] = [];
  let speaker: string | null = null;
  let cursor = 0;
  for (const para of text.split(/\n+/).map((p) => p.trim()).filter(Boolean)) {
    // Unattributed dialogue belongs to the last character who was named.
    const found = findSpeaker(para);
    const paraSpeaker: string | null = found ?? (/[“"«—]/.test(para) ? speaker : null);
    if (found) speaker = found;
    for (const piece of splitLong(para, Math.max(80, pageChars))) {
      const at = text.indexOf(piece, cursor);
      const start = at >= 0 ? at : cursor;
      cursor = start + piece.length;
      const clean = piece.replace(/\*\*/g, "");
      pages.push({ text: clean, speaker: paraSpeaker, emotion: classifyEmotion(clean), expression: null, gestures: [], start });
    }
  }
  // Attach the directives: page i covers [start_i, start_{i+1}); the last one is open-ended.
  const current = new Map<string, string>(); // lower-case character → model expression
  const resolve = (target: string | undefined): string | null => {
    if (!target) return null;
    return names.find((n) => targetsCharacter({ kind: "expr", value: "", target, at: 0 }, n)) ?? null;
  };
  pages.forEach((page, i) => {
    const end = i + 1 < pages.length ? pages[i + 1].start : Number.POSITIVE_INFINITY;
    for (const d of parsed.directives) {
      if (d.at < page.start || d.at >= end) continue;
      const who = d.target ? resolve(d.target) : page.speaker;
      if (!who) continue;
      if (d.kind === "expr") current.set(who.toLowerCase(), d.value);
      else if (page.speaker && who === page.speaker && (GESTURES as readonly string[]).includes(d.value)) page.gestures.push(d.value as GestureName);
    }
    page.expression = page.speaker ? (current.get(page.speaker.toLowerCase()) ?? null) : null;
  });
  return pages;
}
