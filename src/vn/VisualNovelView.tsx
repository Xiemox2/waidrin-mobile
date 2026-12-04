// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 Visual Novel mode for the story: background of the current location, the sprite
// (or avatar) of the character speaking with an expression for the page's emotion, and a
// dialogue box. Tap the box to advance; the actions stay in the bar below (Chat screen).

import { type Event, useStateStore } from "@waidrin/engine";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ImageBackground, Pressable, ScrollView, Text, View } from "react-native";
import { useGameExtras } from "../game/store";
import { useSettings } from "../settings/store";
import { clampScale, colors, fontFamilyFor, spacing } from "../theme";
import { buildVnPages } from "./emotion";
import { blinkSprite, spriteFor, useAvatar, useBackground, useSprites } from "./library";
import { Avatar2D } from "../avatar/AvatarStage";
import { useVrm } from "../avatar/vrm/library";
import type { AvatarGesture } from "../avatar/renderer";

export default function VisualNovelView({ busy }: { busy: boolean }) {
  const { t } = useTranslation();
  const events = useStateStore((s) => s.events);
  const characters = useStateStore((s) => s.characters);
  const protagonist = useStateStore((s) => s.protagonist.name);
  const cards = useGameExtras((s) => s.cards);
  const pageChars = useSettings((s) => s.vn.pageChars);
  const sets = useSprites((s) => s.sets);
  const { modelControl, motion } = useSettings((s) => s.avatar);
  const { vnLayout, textScale, storyFont } = useSettings((s) => s.appearance);
  const scale = clampScale(textScale);
  // v0.6 layouts: classic (sprite centred, box below), side (sprite on the left, narrower box on the right), compact (small box).
  const spriteBox =
    vnLayout === "side"
      ? { position: "absolute" as const, bottom: 0, left: 0, width: "48%" as const, top: "10%" as const }
      : { position: "absolute" as const, bottom: 0, left: "10%" as const, right: "10%" as const, top: "8%" as const };
  const boxStyle =
    vnLayout === "side"
      ? { marginLeft: "46%" as const, marginRight: spacing(2), marginBottom: spacing(3), minHeight: 150, maxHeight: "70%" as const }
      : vnLayout === "compact"
        ? { margin: spacing(2), minHeight: 90, maxHeight: "35%" as const }
        : { margin: spacing(3), minHeight: 150, maxHeight: "55%" as const };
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

  // v0.5.1: while the narration streams, follow the newest page if the reader is on the last one.
  const prevLen = useRef(0);
  useEffect(() => {
    setPage((cur) => (busy && back === 0 && cur >= prevLen.current - 1 ? Math.max(0, pages.length - 1) : cur));
    prevLen.current = pages.length;
  }, [pages.length, busy, back]);

  const p = pages[Math.min(page, Math.max(0, pages.length - 1))];
  const speaker = p?.speaker && p.speaker !== protagonist ? p.speaker : null;
  const avatar = useAvatar(speaker);
  const vrm = useVrm(speaker);
  // The model's expression when it gave one (and control is on); otherwise the keyword classifier.
  const expression = modelControl && p?.expression ? p.expression : (p?.emotion ?? "neutral");
  const sprite = speaker ? (spriteFor(sets, speaker, expression) ?? avatar) : null;
  const blinkUri = speaker ? blinkSprite(sets, speaker) : null;
  const last = page >= pages.length - 1;

  // Gestures of a page play once, when the page is shown (even while it streams).
  const played = useRef(new Set<string>());
  const seq = useRef(0);
  const [gesture, setGesture] = useState<AvatarGesture | null>(null);
  const narrationKey = narrations[narrations.length - 1 - back]?.[1] ?? -1;
  useEffect(() => {
    if (!modelControl || !motion || !speaker || !p) return;
    const fresh = p.gestures.map((g, i) => ({ g, key: `${narrationKey}:${p.start}:${i}` })).filter((x) => !played.current.has(x.key));
    if (fresh.length === 0) return;
    for (const x of fresh) played.current.add(x.key);
    setGesture({ id: ++seq.current, name: fresh[fresh.length - 1].g });
  }, [p, speaker, narrationKey, modelControl, motion]);

  return (
    <ImageBackground source={background ? { uri: background } : undefined} style={{ flex: 1, backgroundColor: "#120d08" }} resizeMode="cover">
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        {sprite || vrm ? (
          <Avatar2D
            vrmUri={vrm}
            uri={sprite}
            blinkUri={blinkUri}
            expression={expression}
            gesture={gesture}
            talking={busy && back === 0 && last}
            motion={motion}
            style={spriteBox}
          />
        ) : null}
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
          style={{ ...boxStyle, backgroundColor: "#0d0905e6", borderColor: colors.gold, borderWidth: 1, borderRadius: 12, padding: spacing(3) }}
        >
          {speaker ? <Text style={{ color: colors.cyan, fontWeight: "700", fontSize: 16, marginBottom: 4 }}>{speaker}</Text> : null}
          <ScrollView>
            <Text style={{ color: "#efe6d8", fontSize: 17 * scale, lineHeight: 25 * scale, fontFamily: fontFamilyFor(storyFont) }}>{p?.text ?? (busy ? "…" : "")}</Text>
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
