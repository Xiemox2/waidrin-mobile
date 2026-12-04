// SPDX-License-Identifier: AGPL-3.0-or-later
import { useTranslation } from "react-i18next";
import { ScrollView } from "react-native";
import { activateBackend } from "../backends";
import { Card, Heading, Label, Segmented } from "../components/ui";
import { type LanguagePreference, setAppLanguage } from "../i18n";
import { useSettings } from "../settings/store";
import { spacing } from "../theme";
import BackendSettings from "./BackendSettings";

export default function Settings() {
  const { t } = useTranslation();
  const uiLanguage = useSettings((s) => s.uiLanguage);
  const storyLanguage = useSettings((s) => s.storyLanguage);
  const update = useSettings((s) => s.update);
  const options: { value: LanguagePreference; label: string }[] = [
    { value: "auto", label: t("settings.auto") },
    { value: "es", label: t("settings.spanish") },
    { value: "en", label: t("settings.english") },
  ];
  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("settings.title")}</Heading>
      <Card>
        <Label>{t("settings.uiLanguage")}</Label>
        <Segmented
          value={uiLanguage}
          options={options}
          onChange={(v) => {
            update(() => ({ uiLanguage: v }));
            setAppLanguage(v);
          }}
        />
        <Label>{t("settings.storyLanguage")}</Label>
        <Segmented
          value={storyLanguage}
          options={options}
          onChange={(v) => {
            update(() => ({ storyLanguage: v }));
            activateBackend();
          }}
        />
      </Card>
      <Card>
        <Heading>{t("backend.title")}</Heading>
        <BackendSettings />
      </Card>
    </ScrollView>
  );
}
