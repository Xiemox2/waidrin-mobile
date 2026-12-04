// SPDX-License-Identifier: AGPL-3.0-or-later
// Per-game narration style (tone, length, point of view, tense, dialogue, extra).

import { useTranslation } from "react-i18next";
import { ScrollView, Text } from "react-native";
import { Card, Field, Heading, Label, Muted, Segmented, styles } from "../components/ui";
import { getExtras, updateExtras, useGameExtras } from "../game/store";
import { buildStyleText, DEFAULT_STYLE } from "../game/style";
import type { GameStyle } from "../game/types";
import { spacing } from "../theme";

export default function Style() {
  const { t } = useTranslation();
  const style = useGameExtras((s) => s.style) ?? DEFAULT_STYLE;
  const set = (patch: Partial<GameStyle>) => updateExtras((e) => ({ ...e, style: { ...(getExtras().style ?? DEFAULT_STYLE), ...patch } }));
  const preview = buildStyleText(style);
  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("style.title")}</Heading>
      <Muted>{t("style.hint")}</Muted>
      <Card>
        <Field label={t("style.tone")} defaultValue={style.tone} placeholder={t("style.tonePlaceholder")} onEndEditing={(e) => set({ tone: e.nativeEvent.text })} autoCapitalize="sentences" />
        <Label>{t("style.length")}</Label>
        <Segmented<GameStyle["length"]>
          value={style.length}
          onChange={(length) => set({ length })}
          options={(["default", "short", "medium", "long"] as const).map((v) => ({ value: v, label: t(`style.length_${v}`) }))}
        />
        <Label>{t("style.pov")}</Label>
        <Segmented<GameStyle["pov"]>
          value={style.pov}
          onChange={(pov) => set({ pov })}
          options={(["default", "second", "first", "third"] as const).map((v) => ({ value: v, label: t(`style.pov_${v}`) }))}
        />
        <Label>{t("style.tense")}</Label>
        <Segmented<GameStyle["tense"]>
          value={style.tense}
          onChange={(tense) => set({ tense })}
          options={(["default", "present", "past"] as const).map((v) => ({ value: v, label: t(`style.tense_${v}`) }))}
        />
        <Label>{t("style.dialogue")}</Label>
        <Segmented<GameStyle["dialogue"]>
          value={style.dialogue}
          onChange={(dialogue) => set({ dialogue })}
          options={(["default", "more", "balanced", "less"] as const).map((v) => ({ value: v, label: t(`style.dialogue_${v}`) }))}
        />
        <Field label={t("style.extra")} multiline defaultValue={style.extra} onEndEditing={(e) => set({ extra: e.nativeEvent.text })} autoCapitalize="sentences" />
      </Card>
      <Label>{t("style.preview")}</Label>
      <Text style={[styles.text, { fontSize: 13, fontFamily: "monospace" }]}>{preview || t("style.none")}</Text>
    </ScrollView>
  );
}
