// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5.1: the warning shown before tools are turned on (always; es/en).

import { Alert } from "react-native";
import { changeToolsSwitch } from "../chat/toolsGate";
import i18n from "../i18n";

/** Shows the warning; resolves true only if the user confirms. */
export function askToolsWarning(): Promise<boolean> {
  const t = i18n.t.bind(i18n);
  return new Promise((resolve) => {
    Alert.alert(
      t("toolsWarning.title"),
      t("toolsWarning.body"),
      [
        { text: t("common.cancel"), style: "cancel", onPress: () => resolve(false) },
        { text: t("toolsWarning.confirm"), style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** v0.6: the same kind of warning for plugins. */
export function askPluginWarning(name: string): Promise<boolean> {
  const t = i18n.t.bind(i18n);
  return new Promise((resolve) => {
    Alert.alert(
      t("plugins.warnTitle", { name }),
      t("plugins.warnBody"),
      [
        { text: t("common.cancel"), style: "cancel", onPress: () => resolve(false) },
        { text: t("plugins.warnConfirm"), style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** Switch handler: ON asks first, OFF applies directly. */
export const switchTools = (next: boolean, apply: (on: boolean, confirmedAt: number) => void | Promise<void>) => changeToolsSwitch(next, askToolsWarning, apply);
