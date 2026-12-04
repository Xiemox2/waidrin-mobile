// SPDX-License-Identifier: AGPL-3.0-or-later
// Editable lorebook of the current game (keywords + relevance).
// v0.5: advanced World Info fields and SillyTavern World Info import / export.

import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { strToU8 } from "fflate";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { CommitField } from "../components/CommitField";
import { confirmDestructive, errorMessage } from "../components/confirm";
import { Button, Card, Heading, Label, Muted, NumberField, Segmented, Toggle, styles } from "../components/ui";
import { archiveFileName } from "../game/archive";
import { exportBytes } from "../game/controller";
import { clampRelevance, newEntry, parseKeywordList, upsertEntry } from "../game/lorebook";
import { getExtras, updateExtras, useGameExtras, useRuntime } from "../game/store";
import { approxTokens, normalizeForMatch } from "../game/text";
import type { LoreEntry, LorePosition, SelectiveLogic } from "../game/types";
import { parseWorldInfo, toSillyTavernWorldInfo } from "../game/worldInfo";
import i18n from "../i18n";
import { colors, spacing } from "../theme";

function AdvancedFields({ entry, set }: { entry: LoreEntry; set: (patch: Partial<LoreEntry>) => void }) {
  const { t } = useTranslation();
  const num = (v: number | undefined, d: number) => v ?? d;
  return (
    <View style={{ borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: 8 }}>
      <Muted>{t("wi.regexHint")}</Muted>
      <CommitField label={t("wi.secondaryKeys")} value={(entry.secondaryKeys ?? []).join(", ")} onCommit={(text) => set({ secondaryKeys: parseKeywordList(text) })} />
      <Label>{t("wi.logic")}</Label>
      <Segmented<SelectiveLogic>
        options={(["andAny", "andAll", "notAny", "notAll"] as const).map((v) => ({ value: v, label: t(`wi.logic_${v}`) }))}
        value={entry.selectiveLogic ?? "andAny"}
        onChange={(selectiveLogic) => set({ selectiveLogic })}
      />
      <Label>{t("wi.position")}</Label>
      <Segmented<LorePosition>
        options={(["before", "after", "end"] as const).map((v) => ({ value: v, label: t(`wi.position_${v}`) }))}
        value={entry.position ?? "after"}
        onChange={(position) => set({ position })}
      />
      <NumberField key={`p-${entry.id}-${entry.probability}`} label={t("wi.probability")} value={num(entry.probability, 100)} onChange={(n) => set({ probability: Math.max(0, Math.min(100, n)) })} />
      <NumberField key={`s-${entry.id}-${entry.sticky}`} label={t("wi.sticky")} value={num(entry.sticky, 0)} onChange={(n) => set({ sticky: Math.max(0, n) })} />
      <NumberField key={`c-${entry.id}-${entry.cooldown}`} label={t("wi.cooldown")} value={num(entry.cooldown, 0)} onChange={(n) => set({ cooldown: Math.max(0, n) })} />
      <CommitField label={t("wi.group")} value={entry.group ?? ""} onCommit={(group) => set({ group: group.trim() || undefined })} />
      <NumberField key={`g-${entry.id}-${entry.groupWeight}`} label={t("wi.groupWeight")} value={num(entry.groupWeight, 100)} onChange={(n) => set({ groupWeight: Math.max(0, n) })} />
      <Toggle label={t("wi.excludeRecursion")} value={entry.excludeRecursion ?? false} onChange={(excludeRecursion) => set({ excludeRecursion })} />
      <Toggle label={t("wi.preventRecursion")} value={entry.preventRecursion ?? false} onChange={(preventRecursion) => set({ preventRecursion })} />
    </View>
  );
}

function EntryEditor({ entry }: { entry: LoreEntry }) {
  const { t } = useTranslation();
  const [advanced, setAdvanced] = useState(false);
  const set = (patch: Partial<LoreEntry>) =>
    updateExtras((e) => ({
      ...e,
      lorebook: e.lorebook.map((x) => (x.id === entry.id ? { ...x, ...patch, updatedAt: Date.now() } : x)),
    }));
  return (
    <View style={{ marginTop: 10 }}>
      <CommitField label={t("lore.entryTitle")} value={entry.title} onCommit={(title) => title.trim() && set({ title: title.trim() })} />
      <CommitField
        label={t("lore.keywords")}
        value={entry.keywords.join(", ")}
        onCommit={(text) => set({ keywords: parseKeywordList(text) })}
      />
      <CommitField label={t("lore.content")} value={entry.content} multiline minHeight={110} onCommit={(content) => set({ content })} />
      <NumberField
        key={`rel-${entry.id}-${entry.relevance}`}
        label={t("lore.relevance")}
        value={entry.relevance}
        onChange={(n) => set({ relevance: clampRelevance(n) })}
      />
      <Toggle label={t("lore.enabled")} value={entry.enabled} onChange={(enabled) => set({ enabled })} />
      <Toggle label={t("lore.constant")} value={entry.constant} onChange={(constant) => set({ constant })} />
      <Toggle label={t("wi.advanced")} value={advanced} onChange={setAdvanced} />
      {advanced ? <AdvancedFields entry={entry} set={set} /> : null}
      <Button
        title={t("lore.delete")}
        variant="ghost"
        onPress={() =>
          confirmDestructive(t("lore.delete"), t("lore.deleteConfirm", { name: entry.title }), () =>
            updateExtras((e) => ({ ...e, lorebook: e.lorebook.filter((x) => x.id !== entry.id) })),
          )
        }
      />
    </View>
  );
}

async function importWorldInfo() {
  const t = i18n.t.bind(i18n);
  try {
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: ["application/json", "text/plain", "*/*"] });
    if (result.canceled || !result.assets?.[0]) return;
    const uri = result.assets[0].uri;
    const text = await FileSystem.readAsStringAsync(uri);
    FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
    const entries = parseWorldInfo(text.replace(/^\uFEFF/, ""));
    updateExtras((e) => ({ ...e, lorebook: entries.reduce((list, entry) => upsertEntry(list, entry), e.lorebook) }));
    Alert.alert(t("lore.title"), t("wi.imported", { count: entries.length }));
  } catch (e) {
    Alert.alert(t("common.error"), errorMessage(e));
  }
}

async function exportWorldInfo() {
  const t = i18n.t.bind(i18n);
  try {
    const json = JSON.stringify(toSillyTavernWorldInfo(getExtras().lorebook), null, 2);
    const name = await exportBytes(`${archiveFileName(useRuntime.getState().currentSaveName || "lorebook").replace(/\.zip$/, "")}-worldinfo.json`, "application/json", strToU8(json));
    Alert.alert(t("lore.title"), t("wi.exported", { name }));
  } catch (e) {
    Alert.alert(t("common.error"), errorMessage(e));
  }
}

export default function Lorebook() {
  const { t } = useTranslation();
  const lorebook = useGameExtras((s) => s.lorebook);
  const injection = useRuntime((s) => s.lastInjection);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const active = new Set(injection?.entries.map((e) => e.id) ?? []);

  const q = normalizeForMatch(query.trim());
  const shown = [...lorebook]
    .filter((e) => !q || normalizeForMatch(`${e.title} ${e.keywords.join(" ")} ${e.content}`).includes(q))
    .sort((a, b) => Number(active.has(b.id)) - Number(active.has(a.id)) || b.updatedAt - a.updatedAt);

  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("lore.title")}</Heading>
      <Muted>{t("lore.hint")}</Muted>
      <View style={{ flexDirection: "row", gap: 8, marginVertical: 10, alignItems: "center" }}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t("lore.search")}
          placeholderTextColor={colors.muted}
          style={[styles.input, { flex: 1 }]}
        />
        <Button
          title={t("lore.add")}
          onPress={() => {
            const entry = newEntry({ title: t("lore.newTitle"), source: "user" });
            updateExtras((e) => ({ ...e, lorebook: [entry, ...e.lorebook] }));
            setOpen(entry.id);
            setQuery("");
          }}
        />
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button title={t("wi.import")} variant="secondary" style={{ flex: 1 }} onPress={importWorldInfo} />
        <Button title={t("wi.export")} variant="secondary" style={{ flex: 1 }} disabled={lorebook.length === 0} onPress={exportWorldInfo} />
      </View>
      <Muted>{t("lore.count", { count: lorebook.length })}</Muted>
      {lorebook.length === 0 && <Muted>{t("lore.empty")}</Muted>}
      {shown.map((e) => (
        <Card key={e.id} style={active.has(e.id) ? { borderColor: colors.lime } : !e.enabled ? { opacity: 0.6 } : undefined}>
          <Pressable onPress={() => setOpen(open === e.id ? null : e.id)}>
            <Text style={[styles.text, { fontWeight: "700", color: colors.gold }]}>
              {e.constant ? "📌 " : ""}
              {e.title}
            </Text>
            <Muted>
              {e.keywords.join(", ") || "—"} · {t("lore.relevance")}: {e.relevance} · {t(`lore.source_${e.source}`)} ·{" "}
              {approxTokens(e.content)} tokens
            </Muted>
            {active.has(e.id) && <Text style={{ color: colors.lime, fontSize: 13 }}>● {t("lore.activeNow")}</Text>}
            {open !== e.id && (
              <Text style={[styles.text, { fontSize: 14, marginTop: 4 }]} numberOfLines={2}>
                {e.content}
              </Text>
            )}
          </Pressable>
          {open === e.id && <EntryEditor entry={e} />}
        </Card>
      ))}
    </ScrollView>
  );
}
