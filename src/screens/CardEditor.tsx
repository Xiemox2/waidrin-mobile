// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 Character Card editor: create / edit every card field, its lorebook and avatar,
// and export it as V2 JSON, V3 JSON or a PNG card (V2 + V3 chunks).

import { strToU8 } from "fflate";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Image, Keyboard, ScrollView, Text, View } from "react-native";
import { CommitField } from "../components/CommitField";
import { confirmDestructive, errorMessage } from "../components/confirm";
import { Button, Card, Heading, Label, Muted, NumberField, Toggle, styles } from "../components/ui";
import { cardFileName, cardToV2, cardToV3, writeCardPng } from "../game/cardExport";
import { isPng } from "../game/cards";
import { exportBytes } from "../game/controller";
import { parseKeywordList } from "../game/lorebook";
import { updateExtras } from "../game/store";
import { makeId } from "../game/text";
import type { CardBookEntry, CharacterCard } from "../game/types";
import { deleteCardAvatar, pickCardAvatar, readAvatarBytes } from "../vn/library";
import { deleteCardVrm, pickCardVrm } from "../avatar/vrm/library";
import { colors, spacing } from "../theme";

export function blankCard(): CharacterCard {
  return { id: makeId("card_"), spec: "v2", name: "", description: "", personality: "", scenario: "", firstMessage: "", tags: [], book: [], importedAt: Date.now() };
}

const GREETING_SEPARATOR = "\n---\n";

export default function CardEditor({ initial, isNew, onClose }: { initial: CharacterCard; isNew: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const [card, setCard] = useState<CharacterCard>(initial);
  const [dirty, setDirty] = useState(isNew);
  // Latest card, also after a field commits on blur right before Save / Export is pressed.
  const ref = useRef(card);
  const set = (patch: Partial<CharacterCard>) => {
    ref.current = { ...ref.current, ...patch };
    setCard(ref.current);
    setDirty(true);
  };
  /** Closes the keyboard (so the focused field commits) and runs `fn` with the final card. */
  const afterCommit = (fn: (c: CharacterCard) => void) => {
    Keyboard.dismiss();
    setTimeout(() => fn(ref.current), 120);
  };
  const setBook = (i: number, patch: Partial<CardBookEntry>) => set({ book: ref.current.book.map((b, j) => (j === i ? { ...b, ...patch } : b)) });

  const save = (card: CharacterCard) => {
    if (!card.name.trim()) {
      Alert.alert(t("common.error"), t("editor.needName"));
      return false;
    }
    const clean = { ...card, name: card.name.trim() };
    updateExtras((e) => ({ ...e, cards: e.cards.some((c) => c.id === clean.id) ? e.cards.map((c) => (c.id === clean.id ? clean : c)) : [...e.cards, clean] }));
    setDirty(false);
    return true;
  };

  const exportAs = async (card: CharacterCard, kind: "v2" | "v3" | "png") => {
    if (!card.name.trim()) {
      Alert.alert(t("common.error"), t("editor.needName"));
      return;
    }
    try {
      let name: string;
      if (kind === "png") {
        const avatar = card.avatar ? await readAvatarBytes(card.avatar) : null;
        if (avatar && !isPng(avatar)) Alert.alert(t("editor.title"), t("editor.notPngAvatar"));
        name = await exportBytes(cardFileName(card, "png"), "image/png", writeCardPng(card, avatar));
      } else {
        const json = JSON.stringify(kind === "v2" ? cardToV2(card) : cardToV3(card), null, 2);
        name = await exportBytes(cardFileName(card, "json", kind === "v2" ? "_v2" : "_v3"), "application/json", strToU8(json));
      }
      Alert.alert(t("editor.title"), t("editor.exported", { name }));
    } catch (e) {
      Alert.alert(t("common.error"), errorMessage(e));
    }
  };

  const field = (key: keyof CharacterCard, label: string, multiline = false, minHeight?: number) => (
    <CommitField label={label} value={String(card[key] ?? "")} multiline={multiline} minHeight={minHeight} onCommit={(v) => set({ [key]: v } as Partial<CharacterCard>)} />
  );

  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{isNew ? t("editor.newTitle") : t("editor.title")}</Heading>
      <Card>
        <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          {card.avatar ? (
            <Image source={{ uri: card.avatar }} style={{ width: 96, height: 128, borderRadius: 8, backgroundColor: colors.panelAlt }} resizeMode="cover" />
          ) : (
            <View style={{ width: 96, height: 128, borderRadius: 8, backgroundColor: colors.panelAlt, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: colors.muted, fontSize: 32 }}>👤</Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Button
              title={t("editor.pickAvatar")}
              variant="secondary"
              onPress={async () => {
                try {
                  const uri = await pickCardAvatar(card.id);
                  if (uri) set({ avatar: uri });
                } catch (e) {
                  Alert.alert(t("common.error"), errorMessage(e));
                }
              }}
            />
            {card.avatar ? (
              <Button
                title={t("editor.removeAvatar")}
                variant="ghost"
                onPress={async () => {
                  await deleteCardAvatar(card.avatar);
                  set({ avatar: undefined });
                }}
              />
            ) : null}
          </View>
        </View>
        <Muted>{t("editor.avatarHint")}</Muted>
        <Label>{t("vrm.label")}</Label>
        <Muted>{card.vrm ? t("vrm.has") : t("vrm.none")}</Muted>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <Button
            title={t("vrm.pick")}
            variant="secondary"
            onPress={async () => {
              try {
                const uri = await pickCardVrm(card.id);
                if (uri) set({ vrm: uri });
              } catch (e) {
                Alert.alert(t("common.error"), errorMessage(e));
              }
            }}
          />
          {card.vrm ? (
            <Button
              title={t("vrm.remove")}
              variant="ghost"
              onPress={async () => {
                await deleteCardVrm(card.vrm);
                set({ vrm: undefined });
              }}
            />
          ) : null}
        </View>
        <Muted>{t("vrm.hint")}</Muted>
      </Card>

      <Card>
        {field("name", t("editor.name"))}
        {field("nickname", t("editor.nickname"))}
        {field("description", t("editor.description"), true, 140)}
        {field("personality", t("editor.personality"), true, 80)}
        {field("scenario", t("editor.scenario"), true, 80)}
        {field("firstMessage", t("editor.firstMessage"), true, 100)}
        <CommitField
          label={t("editor.alternateGreetings")}
          help={t("editor.alternateGreetingsHint")}
          value={(card.alternateGreetings ?? []).join(GREETING_SEPARATOR)}
          multiline
          minHeight={80}
          onCommit={(v) => set({ alternateGreetings: v.split(/\n-{3,}\n/).map((g) => g.trim()).filter(Boolean) })}
        />
        {field("mesExample", t("editor.mesExample"), true, 100)}
        {field("systemPrompt", t("editor.systemPrompt"), true)}
        {field("postHistoryInstructions", t("editor.postHistory"), true)}
        {field("creatorNotes", t("editor.creatorNotes"), true)}
        {field("creator", t("editor.creator"))}
        {field("characterVersion", t("editor.version"))}
        <CommitField label={t("editor.tags")} value={card.tags.join(", ")} onCommit={(v) => set({ tags: parseKeywordList(v) })} />
      </Card>

      <Card>
        <Label>{t("editor.book", { count: card.book.length })}</Label>
        {card.book.map((b, i) => (
          <View key={`b-${i}`} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, marginTop: 8 }}>
            <CommitField label={t("lore.entryTitle")} value={b.name} onCommit={(name) => setBook(i, { name })} />
            <CommitField label={t("lore.keywords")} value={b.keys.join(", ")} onCommit={(v) => setBook(i, { keys: parseKeywordList(v) })} />
            <CommitField label={t("wi.secondaryKeys")} value={(b.wi?.secondaryKeys ?? []).join(", ")} onCommit={(v) => setBook(i, { wi: { ...(b.wi ?? {}), secondaryKeys: parseKeywordList(v) } })} />
            <CommitField label={t("lore.content")} value={b.content} multiline minHeight={80} onCommit={(content) => setBook(i, { content })} />
            <NumberField key={`pr-${i}-${b.priority}`} label={t("lore.relevance")} value={b.priority} onChange={(n) => setBook(i, { priority: Math.max(0, Math.min(100, n)) })} />
            <Toggle label={t("lore.enabled")} value={b.enabled} onChange={(enabled) => setBook(i, { enabled })} />
            <Toggle label={t("lore.constant")} value={b.constant} onChange={(constant) => setBook(i, { constant })} />
            <Button title={t("lore.delete")} variant="ghost" onPress={() => set({ book: ref.current.book.filter((_, j) => j !== i) })} />
          </View>
        ))}
        <Button
          title={t("lore.add")}
          variant="secondary"
          onPress={() => set({ book: [...ref.current.book, { name: t("lore.newTitle"), keys: [], content: "", enabled: true, constant: false, priority: 50 }] })}
        />
        <Muted>{t("editor.bookHint")}</Muted>
      </Card>

      <Card>
        <Button title={t("editor.save")} disabled={!dirty} onPress={() => afterCommit((c) => save(c) && Alert.alert(t("editor.title"), t("editor.saved")))} />
        <Label>{t("editor.export")}</Label>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button title="JSON V2" variant="secondary" style={{ flex: 1 }} onPress={() => afterCommit((c) => exportAs(c, "v2"))} />
          <Button title="JSON V3" variant="secondary" style={{ flex: 1 }} onPress={() => afterCommit((c) => exportAs(c, "v3"))} />
          <Button title="PNG" variant="secondary" style={{ flex: 1 }} onPress={() => afterCommit((c) => exportAs(c, "png"))} />
        </View>
        <Button
          title={t("editor.close")}
          variant="ghost"
          onPress={() => (dirty ? confirmDestructive(t("editor.discard"), t("editor.discardConfirm"), onClose) : onClose())}
        />
        <Text style={[styles.text, { fontSize: 12, color: colors.muted }]}>{t("editor.exportHint")}</Text>
      </Card>
    </ScrollView>
  );
}
