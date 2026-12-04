// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1 Settings → Engine: the active on-device engine (llama.cpp build) and the app update check.

import Constants from "expo-constants";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Linking } from "react-native";
import { getRuntime } from "../backends/device/registry";
import { useSettings } from "../settings/store";
import { checkForUpdate, type ReleaseInfo } from "../updates";
import { errorMessage } from "./confirm";
import { Button, Card, Label, Muted } from "./ui";

export function EngineCard() {
  const { t } = useTranslation();
  const runtimeId = useSettings((s) => s.device.runtime);
  const info = getRuntime(runtimeId).info();
  const version = Constants.expoConfig?.version ?? "0.7.0";
  const [state, setState] = useState<{ checking: boolean; result?: { latest: ReleaseInfo | null; newer: boolean }; error?: string }>({ checking: false });
  return (
    <Card>
      <Label>{t("engine.title")}</Label>
      <Muted>{info.available ? t("engine.active", { name: info.name, version: info.version }) : t("engine.unavailable", { reason: info.reason ?? "" })}</Muted>
      <Muted>{t("engine.howUpdated")}</Muted>
      <Button
        title={t("engine.check")}
        variant="secondary"
        loading={state.checking}
        onPress={async () => {
          setState({ checking: true });
          try {
            setState({ checking: false, result: await checkForUpdate(version, (u) => fetch(u)) });
          } catch (e) {
            setState({ checking: false, error: errorMessage(e) });
          }
        }}
      />
      {state.error ? <Muted>{`${t("common.error")}: ${state.error}`}</Muted> : null}
      {state.result ? (
        <>
          <Muted>
            {state.result.newer && state.result.latest
              ? t("engine.newer", { tag: state.result.latest.tag, current: version })
              : t("engine.upToDate", { current: version })}
          </Muted>
          {state.result.newer && state.result.latest?.url ? (
            <Button title={t("engine.open")} onPress={() => Linking.openURL(state.result?.latest?.url ?? "")} />
          ) : null}
        </>
      ) : null}
    </Card>
  );
}
