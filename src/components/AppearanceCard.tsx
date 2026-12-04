// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6: themes and customization. v0.7.0: presets (purple + OLED black default), a custom palette
// with a simple color picker / hex, live preview and JSON import/export.

import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, ScrollView, Share, Text, View } from "react-native";
import { useSettings } from "../settings/store";
import {
  ACCENTS,
  type AppearanceSettings,
  CUSTOM_KEYS,
  type CustomPalette,
  clampScale,
  colors,
  customFromPreset,
  exportPalette,
  importPalette,
  isHexColor,
  type Palette,
  PALETTES,
  paletteFor,
  pickerSwatches,
  type StoryFont,
  THEME_PRESETS,
  type ThemeName,
  type VnLayout,
} from "../theme";
import { errorMessage } from "./confirm";
import { Button, Card, Field, Heading, Label, Muted, Segmented } from "./ui";

/** A tiny mock of the app drawn with any palette (live preview). */
export function PalettePreview({ p, compact }: { p: Palette; compact?: boolean }) {
  const { t } = useTranslation();
  return (
    <View style={{ backgroundColor: p.bg, borderRadius: 12, padding: compact ? 6 : 10, borderWidth: 1, borderColor: p.border }}>
      <View style={{ backgroundColor: p.aiBubble, borderRadius: 12, padding: compact ? 4 : 8, alignSelf: "flex-start", maxWidth: "85%", flexDirection: "row", alignItems: "center", gap: 6 }}>
        <View style={{ width: compact ? 10 : 18, height: compact ? 10 : 18, borderRadius: 9, backgroundColor: p.cyan }} />
        {compact ? null : <Text style={{ color: p.text, fontSize: 13 }}>{t("appearance.previewAi")}</Text>}
      </View>
      <View style={{ backgroundColor: p.userBubble, borderRadius: 12, padding: compact ? 4 : 8, alignSelf: "flex-end", marginTop: 6, minWidth: compact ? 24 : undefined }}>
        {compact ? null : <Text style={{ color: p.text, fontSize: 13 }}>{t("appearance.previewUser")}</Text>}
      </View>
      <View style={{ flexDirection: "row", gap: 6, marginTop: 6, alignItems: "center" }}>
        <View style={{ backgroundColor: p.gold, borderRadius: 8, paddingHorizontal: compact ? 8 : 12, paddingVertical: compact ? 3 : 6 }}>
          <Text style={{ color: p.onAccent, fontSize: compact ? 9 : 13, fontWeight: "700" }}>{compact ? "Aa" : t("appearance.previewButton")}</Text>
        </View>
        <View style={{ flex: 1, height: compact ? 8 : 12, borderRadius: 6, backgroundColor: p.panel, borderWidth: 1, borderColor: p.border }} />
        {compact ? null : <Text style={{ color: p.muted, fontSize: 12 }}>{t("appearance.previewMuted")}</Text>}
      </View>
    </View>
  );
}

function ColorPicker({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const { t } = useTranslation();
  const { hues, grays } = useMemo(pickerSwatches, []);
  const [hue, setHue] = useState(9);
  const sw = (c: string) => (
    <Pressable key={c} onPress={() => onChange(c)} style={{ width: 28, height: 28, borderRadius: 6, backgroundColor: c, borderWidth: 2, borderColor: c === value ? colors.text : "transparent" }} />
  );
  return (
    <View style={{ gap: 6, marginVertical: 6 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {hues.map((shades, i) => (
          <Pressable key={shades[3]} onPress={() => setHue(i)} style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: shades[3], borderWidth: 2, borderColor: i === hue ? colors.text : "transparent" }} />
        ))}
      </ScrollView>
      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>{hues[hue].map(sw)}</View>
      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>{grays.map(sw)}</View>
      <Field
        key={value}
        label={t("appearance.hex")}
        defaultValue={value}
        placeholder="#8b5cf6"
        onEndEditing={(e) => {
          const v = e.nativeEvent.text.trim();
          const full = v.startsWith("#") ? v : `#${v}`;
          if (isHexColor(full)) onChange(full.toLowerCase());
        }}
      />
    </View>
  );
}

function CustomEditor({ initial, onApply }: { initial: CustomPalette; onApply: (c: CustomPalette) => void }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<CustomPalette>(initial);
  const [key, setKey] = useState<(typeof CUSTOM_KEYS)[number]>("primary");
  const [paste, setPaste] = useState("");
  const preview = paletteFor({ theme: "custom", accent: "", custom: draft });
  const load = (text: string) => {
    try {
      setDraft(importPalette(text));
    } catch (e) {
      Alert.alert(t("appearance.importFailed"), errorMessage(e));
    }
  };
  return (
    <View style={{ marginTop: 8 }}>
      <Label>{t("appearance.livePreview")}</Label>
      <PalettePreview p={preview} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
        {CUSTOM_KEYS.map((k) => (
          <Pressable
            key={k}
            onPress={() => setKey(k)}
            style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: k === key ? colors.gold : colors.border, backgroundColor: colors.panelAlt }}
          >
            <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: draft[k], borderWidth: 1, borderColor: colors.border }} />
            <Text style={{ color: colors.text, fontSize: 13 }}>{t(`appearance.color_${k}`)}</Text>
          </Pressable>
        ))}
      </View>
      <ColorPicker value={draft[key]} onChange={(hex) => setDraft({ ...draft, [key]: hex })} />
      <Button title={t("appearance.apply")} onPress={() => onApply(draft)} />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button
          title={t("appearance.export")}
          variant="secondary"
          style={{ flex: 1 }}
          onPress={() => Share.share({ message: exportPalette(draft), title: "waidrin-palette.json" }).catch(() => undefined)}
        />
        <Button
          title={t("appearance.importFile")}
          variant="secondary"
          style={{ flex: 1 }}
          onPress={async () => {
            const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: ["application/json", "text/plain", "*/*"] });
            if (r.canceled || !r.assets?.[0]) return;
            load(await FileSystem.readAsStringAsync(r.assets[0].uri));
          }}
        />
      </View>
      <Field label={t("appearance.importPaste")} multiline value={paste} onChangeText={setPaste} placeholder='{"format":"waidrin-palette", ...}' />
      {paste.trim() ? <Button title={t("appearance.importApply")} variant="ghost" onPress={() => load(paste)} /> : null}
    </View>
  );
}

export function AppearanceCard() {
  const { t } = useTranslation();
  const a = useSettings((s) => s.appearance);
  const update = useSettings((s) => s.update);
  const set = (patch: Partial<AppearanceSettings>) => update((s) => ({ appearance: { ...s.appearance, ...patch } }));
  const [editing, setEditing] = useState(a.theme === "custom");
  const presets: ThemeName[] = [...THEME_PRESETS, "custom"];
  return (
    <Card>
      <Heading>{t("appearance.title")}</Heading>
      <Label>{t("appearance.theme")}</Label>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {presets.map((name) => {
          const p = name === "custom" ? paletteFor({ theme: "custom", accent: "", custom: a.custom }) : PALETTES[name as keyof typeof PALETTES];
          const selected = a.theme === name;
          return (
            <Pressable
              key={name}
              onPress={() => {
                set({ theme: name, themeChosen: true });
                setEditing(name === "custom");
              }}
              style={{ width: "31%", minWidth: 96, borderRadius: 12, padding: 4, borderWidth: 2, borderColor: selected ? colors.gold : "transparent" }}
            >
              <PalettePreview p={p} compact />
              <Text style={{ color: selected ? colors.gold : colors.text, fontSize: 12, textAlign: "center", marginTop: 4 }}>
                {t(`appearance.theme_${name}`)}
                {name === "oledPurple" ? ` · ${t("appearance.default")}` : ""}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {a.theme !== "custom" ? (
        <>
          <Label>{t("appearance.accent")}</Label>
          <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap", marginVertical: 6 }}>
            <Pressable onPress={() => set({ accent: "", themeChosen: true })} style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: a.accent ? colors.border : colors.text, backgroundColor: colors.panelAlt }} />
            {ACCENTS.map((c) => (
              <Pressable key={c} onPress={() => set({ accent: c, themeChosen: true })} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c, borderWidth: 2, borderColor: a.accent === c ? colors.text : "transparent" }} />
            ))}
          </View>
          <Button
            title={t("appearance.customize")}
            variant="ghost"
            onPress={() => {
              const base = customFromPreset(a.theme as Exclude<ThemeName, "custom">);
              set({ theme: "custom", themeChosen: true, custom: isHexColor(a.accent) ? { ...base, primary: a.accent } : base });
              setEditing(true);
            }}
          />
        </>
      ) : null}
      {a.theme === "custom" && editing ? <CustomEditor initial={a.custom} onApply={(custom) => set({ custom, theme: "custom", themeChosen: true })} /> : null}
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
