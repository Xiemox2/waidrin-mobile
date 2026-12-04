// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";
import { spacing } from "../theme";
import { Button, Heading } from "./ui";

export default function WizardStep({
  title,
  children,
  onNext,
  onBack,
  nextLabel,
}: {
  title: string;
  children: ReactNode;
  onNext?: () => void;
  onBack?: () => void;
  nextLabel?: string;
}) {
  const { t } = useTranslation();
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(10) }} keyboardShouldPersistTaps="handled">
        <Heading>{title}</Heading>
        {children}
      </ScrollView>
      <View style={{ flexDirection: "row", gap: spacing(3), padding: spacing(4), paddingTop: 0 }}>
        {onBack && <Button title={t("common.back")} variant="ghost" onPress={onBack} style={{ flex: 1 }} />}
        {onNext && <Button title={nextLabel ?? t("common.next")} onPress={onNext} style={{ flex: 2 }} />}
      </View>
    </View>
  );
}
