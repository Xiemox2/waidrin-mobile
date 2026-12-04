// SPDX-License-Identifier: AGPL-3.0-or-later
import Constants from "expo-constants";
import { useTranslation } from "react-i18next";
import { Linking, ScrollView, Text } from "react-native";
import { Button, Card, Heading, Label, Muted, styles } from "../components/ui";
import { colors, spacing } from "../theme";

export const SOURCE_URL = "https://github.com/Xiemox2/waidrin-mobile";
export const WAIDRIN_URL = "https://github.com/p-e-w/waidrin";

export default function About() {
  const { t } = useTranslation();
  const version = Constants.expoConfig?.version ?? "0.1.0";
  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }}>
      <Heading>{t("about.title")}</Heading>
      <Card>
        <Text style={[styles.heading, { fontSize: 22, marginBottom: 4 }]}>Waidrin Mobile</Text>
        <Muted>{t("about.version", { version })}</Muted>
        <Text style={[styles.text, { marginTop: 12, color: colors.gold }]}>{t("about.credits")}</Text>
      </Card>
      <Card>
        <Label>{t("about.waidrinTitle")}</Label>
        <Text style={styles.text}>{t("about.waidrin")}</Text>
        <Muted>Copyright © 2025 Philipp Emanuel Weidmann &lt;pew@worldwidemann.com&gt;</Muted>
        <Muted>{t("about.llama")}</Muted>
      </Card>
      <Card>
        <Label>{t("about.licenseTitle")}</Label>
        <Text style={styles.text}>{t("about.license")}</Text>
      </Card>
      <Button title={t("about.source")} variant="secondary" onPress={() => Linking.openURL(SOURCE_URL)} />
      <Button title={t("about.waidrinSource")} variant="ghost" onPress={() => Linking.openURL(WAIDRIN_URL)} />
    </ScrollView>
  );
}
