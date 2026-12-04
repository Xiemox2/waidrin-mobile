// SPDX-License-Identifier: AGPL-3.0-or-later
// Branches / time travel: list of branches of the current game (tree), switch, rename, delete.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView, Text, View } from "react-native";
import { confirmDestructive, errorMessage } from "../components/confirm";
import { Button, Card, Field, Heading, Muted, styles } from "../components/ui";
import { branchTree } from "../game/branches";
import { deleteBranchById, goToBranch, renameBranchById } from "../game/controller";
import { useGameExtras, useRuntime } from "../game/store";
import { colors, spacing } from "../theme";

export default function Branches({ onSwitched }: { onSwitched: () => void }) {
  const { t, i18n } = useTranslation();
  const timeline = useGameExtras((s) => s.timeline);
  const busy = useRuntime((s) => s.busy);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("branches.title")}</Heading>
      <Muted>{t("branches.hint")}</Muted>
      {!timeline && <Muted>{t("branches.noCheckpoints")}</Muted>}
      {timeline &&
        branchTree(timeline).map(({ branch, depth }) => {
          const current = branch.id === timeline.currentBranchId;
          const last = branch.checkpoints.at(-1);
          return (
            <Card key={branch.id} style={{ marginLeft: Math.min(depth, 4) * 14, borderColor: current ? colors.gold : colors.border }}>
              {renaming?.id === branch.id ? (
                <>
                  <Field label={t("branches.rename")} value={renaming.name} onChangeText={(v) => setRenaming({ id: branch.id, name: v })} autoFocus />
                  <Button
                    title={t("common.save")}
                    onPress={() => {
                      renameBranchById(branch.id, renaming.name);
                      setRenaming(null);
                    }}
                  />
                </>
              ) : (
                <Text style={[styles.text, { fontWeight: "700", color: current ? colors.gold : colors.text }]}>
                  {depth > 0 ? "└ " : ""}
                  {branch.name} {current ? `· ${t("branches.current")}` : ""}
                </Text>
              )}
              <Muted>
                {t("branches.turns", { count: last?.turn ?? 0 })}
                {last?.label ? ` · » ${last.label.slice(0, 60)}` : ""}
                {last ? ` · ${new Date(last.at).toLocaleString(i18n.language)}` : ""}
              </Muted>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {!current && (
                  <Button
                    title={t("branches.switch")}
                    variant="secondary"
                    disabled={busy}
                    style={{ flex: 1 }}
                    onPress={() =>
                      goToBranch(branch.id)
                        .then(onSwitched)
                        .catch((e) => Alert.alert(t("common.error"), errorMessage(e)))
                    }
                  />
                )}
                <Button title={t("branches.rename")} variant="ghost" style={{ flex: 1 }} onPress={() => setRenaming({ id: branch.id, name: branch.name })} />
                {!current && (
                  <Button
                    title={t("branches.delete")}
                    variant="ghost"
                    style={{ flex: 1 }}
                    onPress={() => confirmDestructive(t("branches.delete"), t("branches.deleteConfirm", { name: branch.name }), () => deleteBranchById(branch.id))}
                  />
                )}
              </View>
            </Card>
          );
        })}
    </ScrollView>
  );
}
