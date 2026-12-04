// SPDX-License-Identifier: AGPL-3.0-or-later
import { Alert } from "react-native";
import i18n from "../i18n";

/** Asks before a destructive action (deleting saves, entries, cards...). */
export function confirmDestructive(title: string, message: string, onConfirm: () => void, confirmLabel?: string): void {
  Alert.alert(title, message, [
    { text: i18n.t("common.cancel"), style: "cancel" },
    { text: confirmLabel ?? i18n.t("common.yes"), style: "destructive", onPress: onConfirm },
  ]);
}

export function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)) || i18n.t("common.unknownError");
}
