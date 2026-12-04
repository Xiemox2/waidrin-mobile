// SPDX-License-Identifier: AGPL-3.0-or-later
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Modal, StyleSheet, Text, View } from "react-native";
import { colors, spacing } from "../theme";
import { Button } from "./ui";

export function ProcessingOverlay({
  title,
  message,
  tokenCount,
  onCancel,
}: {
  title: string;
  message: string;
  tokenCount: number;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Modal transparent animationType="fade" visible statusBarTranslucent>
      <View style={s.backdrop}>
        <View style={s.box}>
          <ActivityIndicator size="large" color={colors.gold} />
          <Text style={s.title}>{title}</Text>
          {message ? <Text style={s.message}>{message}</Text> : null}
          {tokenCount >= 0 && (
            <Text style={s.tokens}>
              {tokenCount > 0 ? t("processing.tokens", { count: tokenCount }) : t("processing.waiting")}
            </Text>
          )}
          {onCancel && <Button title={t("common.cancel")} variant="ghost" onPress={onCancel} style={{ marginTop: 12 }} />}
        </View>
      </View>
    </Modal>
  );
}

export function ErrorPopup({
  message,
  onRetry,
  onCancel,
}: {
  message: string;
  onRetry?: () => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Modal transparent animationType="fade" visible statusBarTranslucent onRequestClose={onCancel}>
      <View style={s.backdrop}>
        <View style={s.box}>
          <Text style={[s.title, { color: colors.red }]}>{t("common.error")}</Text>
          <Text selectable style={s.message}>
            {message}
          </Text>
          {onRetry && <Button title={t("common.retry")} onPress={onRetry} style={{ alignSelf: "stretch" }} />}
          {onCancel && (
            <Button title={t("common.close")} variant="ghost" onPress={onCancel} style={{ alignSelf: "stretch" }} />
          )}
        </View>
      </View>
    </Modal>
  );
}

const makeOverlayStyles = () =>
  StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.7)", alignItems: "center", justifyContent: "center", padding: 24 },
  box: {
    backgroundColor: colors.panel,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing(6),
    alignItems: "center",
    width: "100%",
    maxWidth: 420,
  },
  title: { color: colors.gold, fontSize: 20, fontWeight: "700", marginTop: spacing(3), textAlign: "center" },
  message: { color: colors.text, fontSize: 15, marginTop: spacing(2), textAlign: "center", marginBottom: spacing(2) },
  tokens: { color: colors.lime, fontSize: 14, marginTop: spacing(2), fontVariant: ["tabular-nums"] },
  });
const s = makeOverlayStyles();
export function refreshOverlayStyles(): void {
  Object.assign(s, makeOverlayStyles());
}
