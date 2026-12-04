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
import { approxTokens } from "../game/text";
import { type BulkAction, bulkEdit, duplicateEntry, filterLore, type LoreFilter, mergeEntries, previewActivation } from "../game/loreTools";
import { useSettings } from "../settings/store";
import type { LoreEntry, LorePosition, LoreSource, SelectiveLogic } from "../game/types";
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
        title={t("lore.duplicate")}
        variant="secondary"
        onPress={() => updateExtras((e) => ({ ...e, lorebook: duplicateEntry(e.lorebook, entry.id, t("lore.copySuffix")).entries }))}
      />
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

function Preview({ lorebook }: { lorebook: LoreEntry[] }) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const depth = useSettings((s) => s.memory.recursionDepth ?? 2);
  const result = text.trim() ? previewActivation(lorebook, text, depth) : [];
  return (
    <Card>
      <Label>{t("lore.preview")}</Label>
      <Muted>{t("lore.previewHint")}</Muted>
      <TextInput value={text} onChangeText={setText} multiline placeholder={t("lore.previewPlaceholder")} placeholderTextColor={colors.muted} style={[styles.input, { minHeight: 70 }]} />
      {text.trim() && result.length === 0 ? <Muted>{t("lore.previewNone")}</Muted> : null}
      {result.map((a) => (
        <Text key={a.entry.id} style={[styles.text, { fontSize: 14 }]}>
          ● {a.entry.title} <Text style={{ color: colors.muted }}>({t(a.depth === -1 ? "lore.byConstant" : a.depth === 0 ? "lore.byText" : "lore.byRecursion", { depth: a.depth })})</Text>
        </Text>
      ))}
    </Card>
  );
}

export default function Lorebook() {
  const { t } = useTranslation();
  const lorebook = useGameExtras((s) => s.lorebook);
  const injection = useRuntime((s) => s.lastInjection);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<LoreFilter>("all");
  const [source, setSource] = useState<LoreSource | "any">("any");
  const [open, setOpen] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showPreview, setShowPreview] = useState(false);
  const active = new Set(injection?.entries.map((e) => e.id) ?? []);

  const shown = filterLore(lorebook, { text: query, filter, source }, active).sort(
    (a, b) => Number(active.has(b.id)) - Number(active.has(a.id)) || b.updatedAt - a.updatedAt,
  );
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const bulk = (action: BulkAction) => {
    updateExtras((e) => ({ ...e, lorebook: bulkEdit(e.lorebook, selected, action) }));
    if (action.kind === "delete") setSelected(new Set());
  };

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
      <Segmented<LoreFilter>
        value={filter}
        onChange={setFilter}
        options={(["all", "enabled", "disabled", "constant", "active", "advanced"] as const).map((v) => ({ value: v, label: t(`lore.filter_${v}`) }))}
      />
      <Segmented<LoreSource | "any">
        value={source}
        onChange={setSource}
        options={(["any", "user", "consolidation", "scene", "card", "memory"] as const).map((v) => ({ value: v, label: v === "any" ? t("lore.anySource") : t(`lore.source_${v}`) }))}
      />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button title={t("wi.import")} variant="secondary" style={{ flex: 1 }} onPress={importWorldInfo} />
        <Button title={t("wi.export")} variant="secondary" style={{ flex: 1 }} disabled={lorebook.length === 0} onPress={exportWorldInfo} />
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button
          title={selecting ? t("lore.selectDone") : t("lore.select")}
          variant="ghost"
          style={{ flex: 1 }}
          onPress={() => {
            setSelecting(!selecting);
            setSelected(new Set());
          }}
        />
        <Button title={t("lore.preview")} variant="ghost" style={{ flex: 1 }} onPress={() => setShowPreview(!showPreview)} />
      </View>
      {showPreview ? <Preview lorebook={lorebook} /> : null}
      {selecting ? (
        <Card>
          <Muted>{t("lore.selected", { count: selected.size })}</Muted>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Button title={t("lore.selectAll")} variant="ghost" onPress={() => setSelected(new Set(shown.map((e) => e.id)))} />
            <Button title={t("lore.bulkEnable")} variant="secondary" disabled={selected.size === 0} onPress={() => bulk({ kind: "enable" })} />
            <Button title={t("lore.bulkDisable")} variant="secondary" disabled={selected.size === 0} onPress={() => bulk({ kind: "disable" })} />
            <Button title={t("lore.bulkConstant")} variant="secondary" disabled={selected.size === 0} onPress={() => bulk({ kind: "constant", value: true })} />
            <Button title={t("lore.bulkNotConstant")} variant="secondary" disabled={selected.size === 0} onPress={() => bulk({ kind: "constant", value: false })} />
            <Button
              title={t("lore.merge")}
              variant="secondary"
              disabled={selected.size < 2}
              onPress={() =>
                confirmDestructive(t("lore.merge"), t("lore.mergeConfirm", { count: selected.size }), () => {
                  updateExtras((e) => ({ ...e, lorebook: mergeEntries(e.lorebook, selected).entries }));
                  setSelected(new Set());
                })
              }
            />
            <Button
              title={t("lore.bulkDelete")}
              variant="ghost"
              disabled={selected.size === 0}
              onPress={() => confirmDestructive(t("lore.bulkDelete"), t("lore.bulkDeleteConfirm", { count: selected.size }), () => bulk({ kind: "delete" }))}
            />
          </View>
        </Card>
      ) : null}
      <Muted>{t("lore.countShown", { count: lorebook.length, shown: shown.length })}</Muted>
      {lorebook.length === 0 && <Muted>{t("lore.empty")}</Muted>}
      {shown.map((e) => (
        <Card key={e.id} style={selected.has(e.id) ? { borderColor: colors.gold, borderWidth: 2 } : active.has(e.id) ? { borderColor: colors.lime } : !e.enabled ? { opacity: 0.6 } : undefined}>
          <Pressable onPress={() => (selecting ? toggle(e.id) : setOpen(open === e.id ? null : e.id))}>
            <Text style={[styles.text, { fontWeight: "700", color: colors.gold }]}>
              {selecting ? (selected.has(e.id) ? "☑ " : "☐ ") : ""}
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
          {open === e.id && !selecting && <EntryEditor entry={e} />}
        </Card>
      ))}
    </ScrollView>
  );
}
