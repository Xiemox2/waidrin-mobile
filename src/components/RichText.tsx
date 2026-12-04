// SPDX-License-Identifier: AGPL-3.0-or-later
// Minimal Markdown: **bold** (Waidrin marks character names this way) and *italic*
// (v0.6.1: flanking rules in markdownInline.ts, so "12 * 8^2" stays as written).
import { stripAvatarTags } from "../avatar/tags";
import { stripDirectorLeak } from "../game/director";
import { Text, type TextStyle } from "react-native";
import { parseInline } from "./markdownInline";
import { useSettings } from "../settings/store";
import { clampScale, colors, fontFamilyFor } from "../theme";

export function RichText({ text, style }: { text: string; style?: TextStyle }) {
  // v0.6: story text size and font from Appearance.
  const scale = useSettings((s) => clampScale(s.appearance.textScale));
  const fontFamily = useSettings((s) => fontFamilyFor(s.appearance.storyFont));
  const paragraphs = stripDirectorLeak(stripAvatarTags(text)).split(/\n{2,}/);
  return (
    <>
      {paragraphs.map((p, pi) => {
        const parts = parseInline(p);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: static text
          <Text key={pi} style={[{ color: colors.text, fontSize: 17 * scale, lineHeight: 26 * scale, marginBottom: 12, fontFamily }, style]}>
            {parts.map((part, i) => {
              if (part.kind === "bold") {
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: static text
                  <Text key={i} style={{ fontWeight: "700", color: colors.gold }}>
                    {part.text}
                  </Text>
                );
              }
              if (part.kind === "italic") {
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: static text
                  <Text key={i} style={{ fontStyle: "italic" }}>
                    {part.text}
                  </Text>
                );
              }
              return part.text;
            })}
          </Text>
        );
      })}
    </>
  );
}
