// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.7.0 "More" hub: every story / agent tool, grouped, with icons (replaces the long ☰ menu).
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView } from "react-native";
import { HubRow, PanelRow, RowGroup, SectionTitle } from "../components/Hub";
import { newGame } from "../game/controller";
import { useRuntime } from "../game/store";
import { MORE_GROUPS } from "../navigation";
import { spacing } from "../theme";

export default function More({ onError }: { onError: (message: string) => void }) {
  const { t } = useTranslation();
  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }}>
      {MORE_GROUPS.map((g, gi) => (
        <Fragment key={g.title}>
          <SectionTitle>{t(g.title)}</SectionTitle>
          <RowGroup>
            {g.items.map((id, i) => (
              <PanelRow key={id} id={id} last={i === g.items.length - 1 && gi !== 0} />
            ))}
            {gi === 0 ? (
              <HubRow
                icon="refresh-outline"
                title={t("menu.reset")}
                hint={t("hub.resetHint")}
                last
                onPress={() => {
                  if (useRuntime.getState().busy) {
                    Alert.alert(t("menu.reset"), t("saves.busy"));
                    return;
                  }
                  Alert.alert(t("menu.reset"), t("menu.resetConfirm"), [
                    { text: t("common.cancel"), style: "cancel" },
                    {
                      text: t("common.yes"),
                      onPress: async () => {
                        try {
                          await newGame();
                        } catch (e) {
                          onError(e instanceof Error ? e.message : String(e));
                        }
                      },
                    },
                  ]);
                }}
              />
            ) : null}
          </RowGroup>
        </Fragment>
      ))}
    </ScrollView>
  );
}
