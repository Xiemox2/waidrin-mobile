// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1 ☰ → Chat memory: what Chat / Agent remembers about the user and about each
// character, across chats. View, edit, pin, delete, add, pause.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { MemoryFact } from "../chat/memory";
import { addManualFact, deleteFact, editFact, forgetAll, forgetCharacter, togglePin, useChatMemory } from "../chat/memoryStore";
import { CommitField } from "../components/CommitField";
import { confirmDestructive } from "../components/confirm";
import { Button, Card, Field, Heading, Label, Muted, NumberField, Toggle, styles } from "../components/ui";
import { DEFAULT_CHAT_MEMORY_SETTINGS } from "../chat/memory";
import { useSettings } from "../settings/store";
import { colors } from "../theme";

function FactList({ scope, facts, characterName }: { scope: string | null; facts: MemoryFact[]; characterName?: string }) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <View>
      {facts.length === 0 ? <Muted>{t("chatMemory.empty")}</Muted> : null}
      {facts.map((f) =>
        editing === f.id ? (
          <CommitField
            key={f.id}
            value={f.text}
            onCommit={(text) => {
              editFact(scope, f.id, text);
              setEditing(null);
            }}
            autoFocus
          />
        ) : (
          <View key={f.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 }}>
            <Pressable onPress={() => togglePin(scope, f.id)} hitSlop={8}>
              <Text style={{ color: f.pinned ? colors.gold : colors.muted }}>{f.pinned ? "★" : "☆"}</Text>
            </Pressable>
            <Pressable style={{ flex: 1 }} onPress={() => setEditing(f.id)}>
              <Text style={[styles.text, { fontSize: 14 }]}>{f.text}</Text>
            </Pressable>
            <Pressable onPress={() => deleteFact(scope, f.id)} hitSlop={8}>
              <Text style={{ color: colors.red }}>✕</Text>
            </Pressable>
          </View>
        ),
      )}
      <Field label={t("chatMemory.add")} value={adding} onChangeText={setAdding} />
      <Button
        title={t("chatMemory.addButton")}
        variant="secondary"
        disabled={!adding.trim()}
        onPress={() => {
          addManualFact(scope, adding.trim(), characterName);
          setAdding("");
        }}
      />
    </View>
  );
}

export default function ChatMemory() {
  const { t } = useTranslation();
  const data = useChatMemory((s) => s.data);
  const lastError = useChatMemory((s) => s.lastError);
  const stored = useSettings((s) => s.chatMemory);
  const settings = { ...DEFAULT_CHAT_MEMORY_SETTINGS, ...(stored ?? {}) };
  const update = useSettings((s) => s.update);
  const set = (patch: Partial<typeof settings>) => update((s) => ({ chatMemory: { ...DEFAULT_CHAT_MEMORY_SETTINGS, ...(s.chatMemory ?? {}), ...patch } }));
  const characters = Object.entries(data.characters).sort((a, b) => a[1].name.localeCompare(b[1].name));
  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
      <Heading>{t("chatMemory.title")}</Heading>
      <Muted>{t("chatMemory.intro")}</Muted>
      <Card>
        <Toggle label={t("chatMemory.enabled")} value={settings.enabled} onChange={(enabled) => set({ enabled })} />
        <Toggle label={t("chatMemory.autoExtract")} value={settings.autoExtract} onChange={(autoExtract) => set({ autoExtract })} />
        <NumberField label={t("chatMemory.every")} value={settings.every} onChange={(n) => set({ every: Math.max(2, Math.min(50, n)) })} />
        <NumberField label={t("chatMemory.budget")} value={settings.budget} onChange={(n) => set({ budget: Math.max(50, Math.min(3000, n)) })} />
        <Muted>{t("chatMemory.help")}</Muted>
        {lastError ? <Text style={{ color: colors.red }}>{t("chatMemory.lastError", { error: lastError })}</Text> : null}
      </Card>
      <Card>
        <Label>{t("chatMemory.user", { count: data.user.length })}</Label>
        <FactList scope={null} facts={data.user} />
      </Card>
      {characters.length === 0 ? <Muted>{t("chatMemory.noCharacters")}</Muted> : null}
      {characters.map(([key, c]) => (
        <Card key={key}>
          <Label>{t("chatMemory.character", { name: c.name, count: c.facts.length })}</Label>
          <FactList scope={key} facts={c.facts} characterName={c.name} />
          <Button title={t("chatMemory.forgetCharacter")} variant="ghost" onPress={() => confirmDestructive(t("chatMemory.forgetCharacter"), c.name, () => forgetCharacter(key))} />
        </Card>
      ))}
      <Button title={t("chatMemory.forgetAll")} variant="ghost" onPress={() => confirmDestructive(t("chatMemory.forgetAll"), t("chatMemory.forgetAllConfirm"), forgetAll)} />
    </ScrollView>
  );
}
