// SPDX-License-Identifier: AGPL-3.0-or-later
// Minimal Markdown: **bold** (Waidrin marks character names this way) and *italic*.
import { stripAvatarTags } from "../avatar/tags";
import { Text, type TextStyle } from "react-native";
import { colors } from "../theme";

export function RichText({ text, style }: { text: string; style?: TextStyle }) {
  const paragraphs = stripAvatarTags(text).split(/\n{2,}/);
  return (
    <>
      {paragraphs.map((p, pi) => {
        const parts = p.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).filter(Boolean);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: static text
          <Text key={pi} style={[{ color: colors.text, fontSize: 17, lineHeight: 26, marginBottom: 12 }, style]}>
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
