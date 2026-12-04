// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1 inline Markdown for RichText: **bold** and *italic*, following CommonMark's
// flanking idea so math is left alone: "12 * 8^2 = 12 * 64" (asterisks with spaces around)
// and "2*3*4" (inside a word / number) are NOT emphasis.

export interface InlineSegment {
  kind: "plain" | "bold" | "italic";
  text: string;
}

const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c);
const isWordChar = (c: string | undefined) => c !== undefined && /[0-9A-Za-z\u00C0-\u024F]/.test(c);

/** Splits a paragraph into plain / bold / italic segments. */
export function parseInline(text: string): InlineSegment[] {
  const out: InlineSegment[] = [];
  let plain = "";
  let i = 0;
  const flush = () => {
    if (plain) out.push({ kind: "plain", text: plain });
    plain = "";
  };
  while (i < text.length) {
    if (text[i] === "*") {
      const strong = text[i + 1] === "*";
      const mark = strong ? "**" : "*";
      const len = mark.length;
      const before = text[i - 1];
      const after = text[i + len];
      // Opener: not after a word character, and followed by a non-space (left-flanking).
      if (!isWordChar(before) && before !== "*" && !isSpace(after) && after !== "*") {
        let j = text.indexOf(mark, i + len);
        while (j !== -1) {
          const inner = text.slice(i + len, j);
          const last = text[j - 1];
          const next = text[j + len];
          // Closer: preceded by a non-space, not followed by a word character; no stray "*"
          // inside, no line break for italics.
          if (!isSpace(last) && !isWordChar(next) && next !== "*" && !inner.includes("*") && (strong || !inner.includes("\n"))) {
            flush();
            out.push({ kind: strong ? "bold" : "italic", text: inner });
            i = j + len;
            break;
          }
          j = text.indexOf(mark, j + 1);
          if (j !== -1 && text.slice(i + len, j).includes("*") && !strong) j = -1;
        }
        if (j !== -1) continue;
      }
      plain += mark;
      i += len;
      continue;
    }
    plain += text[i];
    i++;
  }
  flush();
  return out;
}
