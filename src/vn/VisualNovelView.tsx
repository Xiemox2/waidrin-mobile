// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 Visual Novel mode for the story: background of the current location, the sprite
// (or avatar) of the character speaking with an expression for the page's emotion, and a
// dialogue box. Tap the box to advance; the actions stay in the bar below (Chat screen).

import { type Event, useStateStore } from "@waidrin/engine";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Image, ImageBackground, Pressable, ScrollView, Text, View } from "react-native";
import { useGameExtras } from "../game/store";
import { useSettings } from "../settings/store";
import { colors, spacing } from "../theme";
import { buildVnPages } from "./emotion";
import { spriteFor, useAvatar, useBackground, useSprites } from "./library";

export default function VisualNovelView({ busy }: { busy: boolean }) {
  const { t } = useTranslation();
  const events = useStateStore((s) => s.events);
  const characters = useStateStore((s) => s.characters);
  const protagonist = useStateStore((s) => s.protagonist.name);
  const cards = useGameExtras((s) => s.cards);
  const pageChars = useSettings((s) => s.vn.pageChars);
  const sets = useSprites((s) => s.sets);
  const background = useBackground();

  const narrations = useMemo(() => events.map((e, i) => [e, i] as [Event, number]).filter(([e]) => e.type === "narration"), [events]);
  const [back, setBack] = useState(0); // 0 = latest narration, 1 = the one before…
  const [page, setPage] = useState(0);
  const current = narrations[narrations.length - 1 - back]?.[0];
  const text = current?.type === "narration" ? current.text : "";
  const names = useMemo(() => [...characters.map((c) => c.name), ...cards.map((c) => c.name), protagonist], [characters, cards, protagonist]);
  const pages = useMemo(() => buildVnPages(text, names, pageChars), [text, names, pageChars]);

  // A new narration starts at its first page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on new narration only
  useEffect(() => {
    setBack(0);
    setPage(0);
  }, [narrations.length]);

  const p = pages[Math.min(page, Math.max(0, pages.length - 1))];
  const speaker = p?.speaker && p.speaker !== protagonist ? p.speaker : null;
  const avatar = useAvatar(speaker);
  const sprite = speaker ? (spriteFor(sets, speaker, p?.emotion ?? "neutral") ?? avatar) : null;
  const last = page >= pages.length - 1;

  return (
    <ImageBackground source={background ? { uri: background } : undefined} style={{ flex: 1, backgroundColor: "#120d08" }} resizeMode="cover">
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        {sprite ? <Image source={{ uri: sprite }} style={{ position: "absolute", bottom: 0, left: "10%", right: "10%", top: "8%" }} resizeMode="contain" /> : null}
        <View style={{ flexDirection: "row", justifyContent: "space-between", position: "absolute", top: 8, left: 8, right: 8 }}>
          <Pressable
            disabled={back >= narrations.length - 1}
            onPress={() => {
              setBack(back + 1);
              setPage(0);
            }}
            hitSlop={8}
            style={{ backgroundColor: "#000a", borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 }}
          >
            <Text style={{ color: colors.text, fontSize: 13 }}>⟲ {t("vn.previous")}</Text>
          </Pressable>
          {back > 0 ? (
            <Pressable
              onPress={() => {
                setBack(0);
                setPage(0);
              }}
              hitSlop={8}
              style={{ backgroundColor: "#000a", borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 }}
            >
              <Text style={{ color: colors.gold, fontSize: 13 }}>{t("vn.latest")} ⟳</Text>
            </Pressable>
          ) : null}
        </View>
        <Pressable
          onPress={() => (last ? undefined : setPage(page + 1))}
          onLongPress={() => setPage(Math.max(0, page - 1))}
          style={{ margin: spacing(3), minHeight: 150, maxHeight: "55%", backgroundColor: "#0d0905e6", borderColor: colors.gold, borderWidth: 1, borderRadius: 12, padding: spacing(3) }}
        >
          {speaker ? <Text style={{ color: colors.cyan, fontWeight: "700", fontSize: 16, marginBottom: 4 }}>{speaker}</Text> : null}
          <ScrollView>
            <Text style={{ color: colors.text, fontSize: 17, lineHeight: 25 }}>{p?.text ?? (busy ? "…" : "")}</Text>
          </ScrollView>
          <Text style={{ color: colors.muted, fontSize: 12, textAlign: "right", marginTop: 4 }}>
            {pages.length > 0 ? `${Math.min(page + 1, pages.length)}/${pages.length} ` : ""}
            {last ? (busy ? "…" : t("vn.choose")) : "▶"}
          </Text>
        </Pressable>
      </View>
    </ImageBackground>
  );
}
