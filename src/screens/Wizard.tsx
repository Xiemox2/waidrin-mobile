// SPDX-License-Identifier: AGPL-3.0-or-later
// Setup screens, ported from Waidrin's views (Welcome, ConnectionSetup, GenreSelect,
// CharacterSelect, ScenarioSetup) to React Native.

import { type Gender, type Race, useStateStore } from "@waidrin/engine";
import { useTranslation } from "react-i18next";
import { Image, Pressable, Text, View } from "react-native";
import { Button, Card, Field, Label, Muted, Segmented, styles } from "../components/ui";
import WizardStep from "../components/WizardStep";
import { useSettings } from "../settings/store";
import { colors } from "../theme";
import BackendSettings from "./BackendSettings";
import { useGameExtras } from "../game/store";
import { ProtagonistCardPicker } from "./Cards";

type StepProps = { onNext: () => void; onBack: () => void };

export function Welcome({ onNext }: { onNext: () => void }) {
  const { t } = useTranslation();
  const kind = useSettings((s) => s.activeBackend);
  const kindLabel = { api: t("backend.kindApi"), lan: t("backend.kindLan"), device: t("backend.kindDevice") }[kind];
  return (
    <View style={{ flex: 1, padding: 24, justifyContent: "center" }}>
      <Image source={require("../../assets/icon.png")} style={{ width: 120, height: 120, alignSelf: "center", borderRadius: 24 }} />
      <Text style={[styles.heading, { textAlign: "center", fontSize: 36, marginTop: 16 }]}>{t("welcome.title")}</Text>
      <Text style={[styles.text, { textAlign: "center", color: colors.cyan, marginBottom: 16 }]}>{t("welcome.subtitle")}</Text>
      <Text style={[styles.text, { textAlign: "center", marginBottom: 24 }]}>{t("welcome.description")}</Text>
      <Button title={t("welcome.start")} onPress={onNext} />
      <Muted>{t("welcome.activeBackend", { name: kindLabel })}</Muted>
    </View>
  );
}

export function Connection({ onNext, onBack }: StepProps) {
  const { t } = useTranslation();
  return (
    <WizardStep title={t("connection.title")} onNext={onNext} onBack={onBack}>
      <Muted>{t("connection.description")}</Muted>
      <View style={{ height: 12 }} />
      <BackendSettings />
    </WizardStep>
  );
}

export function Genre({ onNext, onBack }: StepProps) {
  const { t } = useTranslation();
  return (
    <WizardStep title={t("genre.title")} onNext={onNext} onBack={onBack}>
      <Pressable onPress={onNext}>
        <Card style={{ borderColor: colors.gold }}>
          <Text style={[styles.heading, { marginBottom: 4 }]}>{t("genre.fantasy")}</Text>
          <Text style={styles.text}>{t("genre.fantasyDescription")}</Text>
        </Card>
      </Pressable>
      <Muted>{t("genre.comingSoon")}</Muted>
    </WizardStep>
  );
}

export function CharacterSelect({ onNext, onBack }: StepProps) {
  const { t } = useTranslation();
  const gender = useStateStore((s) => s.protagonist.gender);
  const race = useStateStore((s) => s.protagonist.race);
  const set = useStateStore((s) => s.set);
  const cardId = useGameExtras((s) => s.protagonistCardId);
  return (
    <WizardStep title={t("character.title")} onNext={onNext} onBack={onBack}>
      <ProtagonistCardPicker />
      {/* With a Character Card, gender/race are automatic (the card's description rules). */}
      {cardId ? (
        <Muted>{t("cards.autoTraits")}</Muted>
      ) : (
        <>
        <Label>{t("character.gender")}</Label>
        <Segmented<Gender>
          value={gender}
          onChange={(v) =>
            set((s) => {
              s.protagonist.gender = v;
            })
          }
          options={[
            { value: "male", label: t("character.male") },
            { value: "female", label: t("character.female") },
          ]}
        />
        <Label>{t("character.race")}</Label>
        <Segmented<Race>
          value={race}
          onChange={(v) =>
            set((s) => {
              s.protagonist.race = v;
            })
          }
          options={[
            { value: "human", label: t("character.human") },
            { value: "elf", label: t("character.elf") },
            { value: "dwarf", label: t("character.dwarf") },
          ]}
        />
        </>
      )}
      <Muted>{t("character.hint")}</Muted>
    </WizardStep>
  );
}

export function ScenarioSetup({ onNext, onBack }: StepProps) {
  const { t } = useTranslation();
  const world = useStateStore((s) => s.world);
  const protagonist = useStateStore((s) => s.protagonist);
  const set = useStateStore((s) => s.set);
  return (
    <WizardStep title={t("scenario.title")} onNext={onNext} onBack={onBack}>
      <Text style={[styles.heading, { fontSize: 20 }]}>{t("scenario.world")}</Text>
      <Field
        label={t("scenario.name")}
        value={world.name}
        onChangeText={(v) =>
          set((s) => {
            s.world.name = v;
          })
        }
        autoCapitalize="words"
      />
      <Field
        label={t("scenario.description")}
        value={world.description}
        multiline
        onChangeText={(v) =>
          set((s) => {
            s.world.description = v;
          })
        }
        autoCapitalize="sentences"
      />
      <Text style={[styles.heading, { fontSize: 20 }]}>{t("scenario.protagonist")}</Text>
      <Field
        label={t("scenario.name")}
        value={protagonist.name}
        onChangeText={(v) =>
          set((s) => {
            s.protagonist.name = v;
          })
        }
        autoCapitalize="words"
      />
      <Field
        label={t("scenario.biography")}
        value={protagonist.biography}
        multiline
        onChangeText={(v) =>
          set((s) => {
            s.protagonist.biography = v;
          })
        }
        autoCapitalize="sentences"
      />
      <Muted>{t("scenario.hint")}</Muted>
    </WizardStep>
  );
}
