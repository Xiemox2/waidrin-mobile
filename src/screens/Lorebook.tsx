// SPDX-License-Identifier: AGPL-3.0-or-later
// Editable lorebook of the current game (keywords + relevance).

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { CommitField } from "../components/CommitField";
import { confirmDestructive } from "../components/confirm";
import { Button, Card, Heading, Muted, NumberField, Toggle, styles } from "../components/ui";
import { clampRelevance, newEntry, parseKeywordList } from "../game/lorebook";
import { updateExtras, useGameExtras, useRuntime } from "../game/store";
import { approxTokens, normalizeForMatch } from "../game/text";
import type { LoreEntry } from "../game/types";
import { colors, spacing } from "../theme";

function EntryEditor({ entry }: { entry: LoreEntry }) {
  const { t } = useTranslation();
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
