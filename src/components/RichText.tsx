// SPDX-License-Identifier: AGPL-3.0-or-later
// Minimal Markdown: **bold** (Waidrin marks character names this way) and *italic*.
import { stripAvatarTags } from "../avatar/tags";
import { stripDirectorLeak } from "../game/director";
import { Text, type TextStyle } from "react-native";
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
        const parts = p.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).filter(Boolean);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: static text
          <Text key={pi} style={[{ color: colors.text, fontSize: 17 * scale, lineHeight: 26 * scale, marginBottom: 12, fontFamily }, style]}>
            {parts.map((part, i) => {
              if (part.startsWith("**") && part.endsWith("**")) {
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: static text
                  <Text key={i} style={{ fontWeight: "700", color: colors.gold }}>
                    {part.slice(2, -2)}
                  </Text>
                );
              }
              if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: static text
                  <Text key={i} style={{ fontStyle: "italic" }}>
                    {part.slice(1, -1)}
                  </Text>
                );
              }
              return part;
            })}
          </Text>
        );
      })}
    </>
  );
}
