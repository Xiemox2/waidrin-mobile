// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6: themes and customization (Settings screen).

import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { useSettings } from "../settings/store";
import { ACCENTS, type AppearanceSettings, clampScale, colors, isHexColor, type StoryFont, type ThemeName, type VnLayout } from "../theme";
import { Card, Field, Heading, Label, Muted, Segmented } from "./ui";

export function AppearanceCard() {
  const { t } = useTranslation();
  const a = useSettings((s) => s.appearance);
  const update = useSettings((s) => s.update);
  const set = (patch: Partial<AppearanceSettings>) => update((s) => ({ appearance: { ...s.appearance, ...patch } }));
  return (
    <Card>
      <Heading>{t("appearance.title")}</Heading>
      <Label>{t("appearance.theme")}</Label>
      <Segmented<ThemeName>
        value={a.theme}
        onChange={(theme) => set({ theme })}
        options={(["dark", "light", "midnight"] as const).map((v) => ({ value: v, label: t(`appearance.theme_${v}`) }))}
      />
      <Label>{t("appearance.accent")}</Label>
      <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap", marginVertical: 6 }}>
        <Pressable onPress={() => set({ accent: "" })} style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: a.accent ? colors.border : colors.text, backgroundColor: colors.panelAlt }} />
        {ACCENTS.map((c) => (
          <Pressable key={c} onPress={() => set({ accent: c })} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c, borderWidth: 2, borderColor: a.accent === c ? colors.text : "transparent" }} />
        ))}
      </View>
      <Field
        label={t("appearance.customAccent")}
        defaultValue={a.accent}
        placeholder="#d9b25f"
        autoCapitalize="none"
        onEndEditing={(e) => {
          const v = e.nativeEvent.text.trim();
          if (v === "" || isHexColor(v)) set({ accent: v });
        }}
      />
      <Label>{t("appearance.textSize")}</Label>
      <Segmented<string>
        value={String(clampScale(a.textScale))}
        onChange={(v) => set({ textScale: Number(v) })}
        options={["0.9", "1", "1.15", "1.3", "1.5"].map((v) => ({ value: v, label: `${Math.round(Number(v) * 100)}%` }))}
      />
      <Label>{t("appearance.font")}</Label>
      <Segmented<StoryFont>
        value={a.storyFont}
        onChange={(storyFont) => set({ storyFont })}
        options={(["system", "serif", "monospace"] as const).map((v) => ({ value: v, label: t(`appearance.font_${v}`) }))}
      />
      <Label>{t("appearance.vnLayout")}</Label>
      <Segmented<VnLayout>
        value={a.vnLayout}
        onChange={(vnLayout) => set({ vnLayout })}
        options={(["classic", "side", "compact"] as const).map((v) => ({ value: v, label: t(`appearance.vn_${v}`) }))}
      />
      <Muted>{t("appearance.hint")}</Muted>
    </Card>
  );
}
