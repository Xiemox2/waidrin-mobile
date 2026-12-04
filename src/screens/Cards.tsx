// SPDX-License-Identifier: AGPL-3.0-or-later
// Character Cards V1/V2/V3: import, use as protagonist or as an NPC in the current game.

import { useStateStore } from "@waidrin/engine";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Image, Pressable, ScrollView, Text, View } from "react-native";
import { confirmDestructive, errorMessage } from "../components/confirm";
import { ProcessingOverlay } from "../components/Overlays";
import { Button, Card, Heading, Label, Muted, Segmented, styles } from "../components/ui";
import type { CardBatchResult } from "../game/cardBatch";
import { pickCardFolder, pickCharacterCard, pickManyCards } from "../game/cardImport";
import { addCard, addCardAsNpc, removeCard, setProtagonistCard } from "../game/runner";
import { getExtras, useGameExtras, useRuntime } from "../game/store";
import type { CharacterCard } from "../game/types";
import i18n from "../i18n";
import { deleteCardAvatar } from "../vn/library";
import { colors, spacing } from "../theme";
import CardEditor, { blankCard } from "./CardEditor";

/** Views in which the protagonist has not been generated yet. */
const BEFORE_WORLD = ["welcome", "connection", "genre", "character"];

export async function importCardInteractive(): Promise<CharacterCard | null> {
  const t = i18n.t.bind(i18n);
  try {
    const card = await pickCharacterCard();
    if (card) {
      addCard(card);
      Alert.alert(t("cards.title"), t("cards.imported", { name: card.name }));
    }
    return card;
  } catch (e) {
    Alert.alert(t("common.error"), errorMessage(e));
    return null;
  }
}

function CardItem({ card, onEdit }: { card: CharacterCard; onEdit: () => void }) {
  const { t } = useTranslation();
  const view = useStateStore((s) => s.view);
  const busy = useRuntime((s) => s.busy);
  const protagonistCardId = useGameExtras((s) => s.protagonistCardId);
  const [expanded, setExpanded] = useState(false);
  const isProtagonist = protagonistCardId === card.id;
  const canPickProtagonist = BEFORE_WORLD.includes(view);

  return (
    <Card style={isProtagonist ? { borderColor: colors.gold } : undefined}>
      <Pressable onPress={() => setExpanded(!expanded)}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          {card.avatar ? <Image source={{ uri: card.avatar }} style={{ width: 44, height: 44, borderRadius: 22 }} /> : null}
          <Text style={[styles.heading, { fontSize: 19, marginBottom: 2, flex: 1 }]}>{card.name}</Text>
        </View>
        <Muted>
          {card.spec.toUpperCase()}
          {card.creator ? ` · ${card.creator}` : ""}
          {card.tags.length ? ` · ${card.tags.slice(0, 6).join(", ")}` : ""} · {t("cards.book", { count: card.book.length })}
        </Muted>
        {isProtagonist && <Text style={{ color: colors.gold, marginTop: 4 }}>★ {t("cards.protagonistSelected")}</Text>}
        <Text style={[styles.text, { fontSize: 14, marginTop: 6 }]} numberOfLines={expanded ? undefined : 3}>
          {card.description || card.personality}
        </Text>
      </Pressable>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
        {canPickProtagonist ? (
          <Button
            title={isProtagonist ? t("cards.clearProtagonist") : t("cards.asProtagonist")}
            variant={isProtagonist ? "ghost" : "primary"}
            style={{ flexGrow: 1 }}
            onPress={() => setProtagonistCard(isProtagonist ? null : card.id)}
          />
        ) : null}
        {view === "chat" ? (
          <Button
            title={t("cards.asNpc")}
            style={{ flexGrow: 1 }}
            disabled={busy}
            onPress={() => {
              try {
                // No gender/race questions: chosen automatically, the card's description rules.
                addCardAsNpc(card.id);
                Alert.alert(t("cards.title"), t("cards.npcAdded", { name: card.name }));
              } catch (e) {
                Alert.alert(t("common.error"), errorMessage(e));
              }
            }}
          />
        ) : null}
        <Button title={t("editor.edit")} variant="secondary" style={{ flexGrow: 1 }} onPress={onEdit} />
        <Button
          title={t("cards.delete")}
          variant="ghost"
          style={{ flexGrow: 1 }}
          onPress={() =>
            confirmDestructive(t("cards.delete"), t("cards.deleteConfirm", { name: card.name }), () => {
              removeCard(card.id);
              deleteCardAvatar(card.avatar);
            })
          }
        />
      </View>
      {!canPickProtagonist && view !== "chat" ? <Muted>{t("cards.npcNeedsChat")}</Muted> : null}
    </Card>
  );
}

function BatchSummary({ result, onClose }: { result: CardBatchResult; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Card style={{ borderColor: colors.cyan }}>
      <Label>{t("cards.summaryTitle")}</Label>
      <Text style={styles.text}>
        {t("cards.summary", { imported: result.imported.length, duplicates: result.duplicates.length, failed: result.failures.length })}
      </Text>
      {result.imported.length > 0 && <Muted>✓ {result.imported.map((c) => c.name).join(", ")}</Muted>}
      {result.duplicates.length > 0 && (
        <Muted>
          {t("cards.duplicates")}: {result.duplicates.join(", ")}
        </Muted>
      )}
      {result.failures.map((f) => (
        <Text key={f.name} style={{ color: colors.red, fontSize: 13, marginTop: 2 }}>
          ✕ {f.name}: {f.reason}
        </Text>
      ))}
      <Button title={t("common.close")} variant="ghost" onPress={onClose} />
    </Card>
  );
}

export default function Cards() {
  const { t } = useTranslation();
  const cards = useGameExtras((s) => s.cards);
  const view = useStateStore((s) => s.view);
  const [progress, setProgress] = useState<{ done: number; total: number; current: string } | null>(null);
  const [summary, setSummary] = useState<CardBatchResult | null>(null);
  const [editing, setEditing] = useState<{ card: CharacterCard; isNew: boolean } | null>(null);

  const bulk = async (kind: "files" | "folder") => {
    setSummary(null);
    try {
      const onProgress = (done: number, total: number, current: string) => setProgress({ done, total, current });
      const picker = kind === "files" ? pickManyCards : pickCardFolder;
      const result = await picker(getExtras().cards, onProgress);
      if (result) {
        for (const card of result.imported) addCard(card);
        setSummary(result);
      }
    } catch (e) {
      Alert.alert(t("common.error"), errorMessage(e));
    } finally {
      setProgress(null);
    }
  };

  if (editing) return <CardEditor initial={editing.card} isNew={editing.isNew} onClose={() => setEditing(null)} />;

  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }}>
      <Heading>{t("cards.title")}</Heading>
      <Muted>{t("cards.hint")}</Muted>
      <Button title={t("cards.import")} onPress={() => importCardInteractive()} style={{ marginTop: 10 }} />
      <Button title={t("cards.importMany")} variant="secondary" onPress={() => bulk("files")} />
      <Button title={t("cards.importFolder")} variant="secondary" onPress={() => bulk("folder")} />
      <Muted>{t("cards.bulkHint")}</Muted>
      <Button title={t("editor.create")} variant="ghost" onPress={() => setEditing({ card: blankCard(), isNew: true })} />
      {summary && <BatchSummary result={summary} onClose={() => setSummary(null)} />}
      {view !== "chat" && !BEFORE_WORLD.includes(view) ? <Muted>{t("cards.protagonistLocked")}</Muted> : null}
      {view !== "chat" ? <Muted>{t("cards.npcNeedsChat")}</Muted> : null}
      {cards.length === 0 && <Muted>{t("cards.empty")}</Muted>}
      {cards.map((c) => (
        <CardItem key={c.id} card={c} onEdit={() => setEditing({ card: c, isNew: false })} />
      ))}
      {progress && (
        <ProcessingOverlay
          title={t("cards.importing", { done: Math.min(progress.done + 1, progress.total), total: progress.total })}
          message={progress.current}
          tokenCount={-1}
        />
      )}
    </ScrollView>
  );
}

/** Protagonist choice on the wizard's Character screen. */
export function ProtagonistCardPicker() {
  const { t } = useTranslation();
  const cards = useGameExtras((s) => s.cards);
  const selected = useGameExtras((s) => s.protagonistCardId);
  return (
    <Card>
      <Label>{t("cards.chooseProtagonist")}</Label>
      <Segmented<string>
        value={selected ?? "__none"}
        onChange={(id) => setProtagonistCard(id === "__none" ? null : id)}
        options={[{ value: "__none", label: t("cards.noneAi") }, ...cards.map((c) => ({ value: c.id, label: c.name }))]}
      />
      <Button title={t("cards.import")} variant="secondary" onPress={() => importCardInteractive()} />
    </Card>
  );
}
