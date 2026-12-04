// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5.1 avatar control by the model (pure). The model writes lightweight inline tags
// while it narrates / talks; the app parses them during streaming, hides them from the
// visible text and uses them to change the expression or play a gesture.
//
// FORMAT (documented for models and users):
//   [expr:happy]            change the speaking character's expression
//   [expr:Borin=angry]      change the expression of a named character
//   [anim:nod]              play a gesture on the speaking character
//   [anim:Borin=jump]       play a gesture on a named character
// Tags go right before the sentence they apply to. Keys are case-insensitive, ":" or "="
// both work after the key. Unknown names are ignored (the tag is still hidden).
//
// Because the whole text is re-parsed on every streamed update, a tag split across chunks
// ("[ex" + "pr:joy]") works with no extra state: an incomplete tag at the very end of the
// text is simply held back until it is complete.

export const GESTURES = ["nod", "shake", "jump", "tremble", "bow", "lean", "wave"] as const;
export type GestureName = (typeof GESTURES)[number];

export interface AvatarDirective {
  kind: "expr" | "anim";
  /** Lower-case expression or gesture name as written by the model. */
  value: string;
  /** Character the tag is for (as written), or undefined = whoever is speaking. */
  target?: string;
  /** Index in the clean text where the tag was (what was visible before it). */
  at: number;
}

export interface ParsedAvatarText {
  /** Text without tags (and without a tag still being written at the end). */
  text: string;
  directives: AvatarDirective[];
  /** True while an unfinished tag at the end is being held back. */
  pending: boolean;
}

const KEYS = ["expr", "anim"];
const TAG = /\[(expr|anim)\s*[:=]\s*([^\][\n]{1,60}?)\s*\]/gi;
const MAX_TAG = 70;

/** True when `tail` (text from the last "[") could still become a tag. */
function couldBeTag(tail: string): boolean {
  if (tail.length > MAX_TAG || tail.includes("]") || tail.includes("\n")) return false;
  const body = tail.slice(1).toLowerCase();
  const m = body.match(/^([a-z]*)([\s\S]*)$/);
  if (!m) return false;
  const [, word, rest] = m;
  if (rest === "") return KEYS.some((k) => k.startsWith(word));
  return KEYS.includes(word) && /^\s*([:=][\s\S]*)?$/.test(rest);
}

/** Splits `raw` into visible text and directives. Safe to call on every streamed update. */
export function parseAvatarTags(raw: string): ParsedAvatarText {
  let body = raw;
  let pending = false;
  const open = raw.lastIndexOf("[");
  if (open >= 0 && couldBeTag(raw.slice(open))) {
    body = raw.slice(0, open);
    pending = true;
  }
  const directives: AvatarDirective[] = [];
  let text = "";
  let last = 0;
  for (const m of body.matchAll(TAG)) {
    const start = m.index ?? 0;
    text += body.slice(last, start);
    last = start + m[0].length;
    // Drop one space after the tag when it would double up with the one before it.
    if ((text === "" || /[ \n]$/.test(text)) && body[last] === " ") last++;
    const kind = m[1].toLowerCase() as "expr" | "anim";
    const value = m[2].trim();
    const eq = value.indexOf("=");
    const target = eq > 0 ? value.slice(0, eq).trim() : undefined;
    const name = (eq > 0 ? value.slice(eq + 1) : value).trim().toLowerCase();
    if (name) directives.push({ kind, value: name, target: target || undefined, at: text.length });
  }
  text += body.slice(last);
  return { text, directives, pending };
}

export function stripAvatarTags(raw: string): string {
  return raw.includes("[") ? parseAvatarTags(raw).text : raw;
}

/** Feeds chunks; returns what became visible and which directives appeared with them. */
export class AvatarStreamParser {
  private raw = "";
  private shown = 0;
  private seen = 0;

  push(chunk: string): { text: string; directives: AvatarDirective[] } {
    this.raw += chunk;
    const parsed = parseAvatarTags(this.raw);
    const text = parsed.text.slice(this.shown);
    this.shown = parsed.text.length;
    const directives = parsed.directives.slice(this.seen);
    this.seen = parsed.directives.length;
    return { text, directives };
  }

  /** Everything received so far, parsed (the end of the stream releases a held-back "["). */
  finish(): ParsedAvatarText {
    const parsed = parseAvatarTags(this.raw);
    if (parsed.pending) return { ...parsed, text: parsed.text + this.raw.slice(this.raw.lastIndexOf("[")), pending: false };
    return parsed;
  }
}

// --- Which directive applies to whom ---------------------------------------------------------

const firstName = (n: string) => n.trim().toLowerCase().split(/\s+/)[0] ?? "";

/** Does a directive target `name`? Untargeted directives belong to the current speaker. */
export function targetsCharacter(d: AvatarDirective, name: string | null | undefined): boolean {
  if (!d.target) return true;
  if (!name) return false;
  const a = d.target.trim().toLowerCase();
  const b = name.trim().toLowerCase();
  return a === b || firstName(a) === firstName(b);
}

/** The last expression for `speaker` among directives with `at` in (from, to]. */
export function expressionAt(directives: AvatarDirective[], speaker: string | null | undefined, to: number, from = -1): string | null {
  let found: string | null = null;
  for (const d of directives) {
    if (d.kind === "expr" && d.at > from && d.at <= to && targetsCharacter(d, speaker)) found = d.value;
  }
  return found;
}

/** Gestures for `speaker` with `at` in (from, to], in order. */
export function gesturesIn(directives: AvatarDirective[], speaker: string | null | undefined, to: number, from = -1): GestureName[] {
  return directives
    .filter((d) => d.kind === "anim" && d.at > from && d.at <= to && targetsCharacter(d, speaker) && (GESTURES as readonly string[]).includes(d.value))
    .map((d) => d.value as GestureName);
}

// --- Instructions for the model ------------------------------------------------------------

export interface AvatarInstructionOptions {
  /** Expressions of the sprites available, per character (empty = none: gestures only). */
  expressions: Record<string, string[]>;
  /** Names are given in the tags only when several characters can appear. */
  multi: boolean;
  /** In chat the model is a single speaker: no names needed. */
  gestures?: boolean;
}

/** Text appended to the narration / chat system prompt. Short on purpose. */
export function avatarInstructions(opts: AvatarInstructionOptions): string {
  const chars = Object.entries(opts.expressions).filter(([, e]) => e.length > 0);
  const lines: string[] = ["Your text drives an animated character portrait. Insert short control tags in the text; they are hidden from the reader."];
  if (chars.length > 0) {
    const ex = opts.multi ? "[expr:Name=happy]" : "[expr:happy]";
    lines.push(`Expression: ${ex}. Use only the names listed here:`);
    for (const [name, exprs] of chars) lines.push(`${opts.multi ? `${name}: ` : ""}${exprs.join(", ")}`);
  }
  if (opts.gestures !== false) {
    lines.push(`Gesture: ${opts.multi ? "[anim:Name=nod]" : "[anim:nod]"}. Options: ${GESTURES.join(", ")}.`);
  }
  lines.push(`Put a tag just before the sentence it applies to, only when the expression or movement changes (about one or two per paragraph). ${opts.multi ? "Omit Name= to mean whoever is speaking. " : ""}Never explain the tags.`);
  return lines.join("\n");
}
