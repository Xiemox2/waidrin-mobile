// SPDX-License-Identifier: AGPL-3.0-or-later
// Character Cards V1/V2/V3: import, use as protagonist or as an NPC in the current game.

import { type Gender, type Race, useStateStore } from "@waidrin/engine";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { confirmDestructive, errorMessage } from "../components/confirm";
import { Button, Card, Heading, Label, Muted, Segmented, styles } from "../components/ui";
import { guessGenderRace } from "../game/cards";
import { pickCharacterCard } from "../game/cardImport";
import { addCard, addCardAsNpc, removeCard, setProtagonistCard } from "../game/runner";
import { useGameExtras, useRuntime } from "../game/store";
import type { CharacterCard } from "../game/types";
import i18n from "../i18n";
import { colors, spacing } from "../theme";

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

function GenderRacePicker({
  value,
  onChange,
}: {
  value: { gender: Gender; race: Race };
  onChange: (v: { gender: Gender; race: Race }) => void;
}) {
  const { t } = useTranslation();
  return (
    <View>
      <Label>{t("cards.gender")}</Label>
      <Segmented<Gender>
        value={value.gender}
        onChange={(gender) => onChange({ ...value, gender })}
        options={[
          { value: "male", label: t("character.male") },
          { value: "female", label: t("character.female") },
        ]}
      />
      <Label>{t("cards.race")}</Label>
      <Segmented<Race>
        value={value.race}
        onChange={(race) => onChange({ ...value, race })}
        options={[
          { value: "human", label: t("character.human") },
          { value: "elf", label: t("character.elf") },
          { value: "dwarf", label: t("character.dwarf") },
        ]}
      />
    </View>
  );
}

function CardItem({ card }: { card: CharacterCard }) {
  const { t } = useTranslation();
  const view = useStateStore((s) => s.view);
  const busy = useRuntime((s) => s.busy);
  const protagonistCardId = useGameExtras((s) => s.protagonistCardId);
  const [looks, setLooks] = useState(() => guessGenderRace(card));
  const [expanded, setExpanded] = useState(false);
  const isProtagonist = protagonistCardId === card.id;
  const canPickProtagonist = BEFORE_WORLD.includes(view);

  return (
    <Card style={isProtagonist ? { borderColor: colors.gold } : undefined}>
      <Pressable onPress={() => setExpanded(!expanded)}>
        <Text style={[styles.heading, { fontSize: 19, marginBottom: 2 }]}>{card.name}</Text>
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
      {expanded && <GenderRacePicker value={looks} onChange={setLooks} />}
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
              if (!expanded) {
                // Show the gender/race choice first.
                setExpanded(true);
                return;
              }
              try {
                addCardAsNpc(card.id, looks.gender, looks.race);
                Alert.alert(t("cards.title"), t("cards.npcAdded", { name: card.name }));
              } catch (e) {
                Alert.alert(t("common.error"), errorMessage(e));
              }
            }}
          />
        ) : null}
        <Button
          title={t("cards.delete")}
          variant="ghost"
          style={{ flexGrow: 1 }}
          onPress={() => confirmDestructive(t("cards.delete"), t("cards.deleteConfirm", { name: card.name }), () => removeCard(card.id))}
        />
      </View>
      {!canPickProtagonist && view !== "chat" ? <Muted>{t("cards.npcNeedsChat")}</Muted> : null}
    </Card>
  );
}

export default function Cards() {
  const { t } = useTranslation();
  const cards = useGameExtras((s) => s.cards);
  const view = useStateStore((s) => s.view);
  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }}>
      <Heading>{t("cards.title")}</Heading>
      <Muted>{t("cards.hint")}</Muted>
      <Button title={t("cards.import")} onPress={() => importCardInteractive()} style={{ marginVertical: 10 }} />
      {view !== "chat" && !BEFORE_WORLD.includes(view) ? <Muted>{t("cards.protagonistLocked")}</Muted> : null}
      {view !== "chat" ? <Muted>{t("cards.npcNeedsChat")}</Muted> : null}
      {cards.length === 0 && <Muted>{t("cards.empty")}</Muted>}
      {cards.map((c) => (
        <CardItem key={c.id} card={c} />
      ))}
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
