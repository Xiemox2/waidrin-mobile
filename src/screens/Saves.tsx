// SPDX-License-Identifier: AGPL-3.0-or-later
// "My games": save slots (create, load, rename, delete) with autosave.

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView, Text, TextInput, View } from "react-native";
import { confirmDestructive, errorMessage } from "../components/confirm";
import { Button, Card, Field, Heading, Muted, styles } from "../components/ui";
import { deleteGame, flush, listGames, loadGame, newGame, renameGame } from "../game/controller";
import type { SaveMeta } from "../game/saves";
import { useRuntime } from "../game/store";
import { colors, spacing } from "../theme";

export default function Saves({ onOpened }: { onOpened: () => void }) {
  const { t, i18n } = useTranslation();
  const [games, setGames] = useState<SaveMeta[]>([]);
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [working, setWorking] = useState(false);
  const currentId = useRuntime((s) => s.currentSaveId);
  const busy = useRuntime((s) => s.busy);
  const lastAutosave = useRuntime((s) => s.lastAutosave);

  const refresh = useCallback(async () => {
    await flush();
    setGames(await listGames());
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const run = async (fn: () => Promise<void>, close = false) => {
    if (busy) {
      Alert.alert(t("saves.title"), t("saves.busy"));
      return;
    }
    setWorking(true);
    try {
      await fn();
      await refresh();
      if (close) onOpened();
    } catch (e) {
      Alert.alert(t("common.error"), errorMessage(e));
    } finally {
      setWorking(false);
    }
  };

  const date = (ms: number) => new Date(ms).toLocaleString(i18n.language);

  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("saves.title")}</Heading>
      <Card>
        <Field label={t("saves.newName")} value={newName} onChangeText={setNewName} autoCapitalize="sentences" />
        <Button
          title={t("saves.newGame")}
          loading={working}
          onPress={() =>
            run(async () => {
              await newGame(newName);
              setNewName("");
            }, true)
          }
        />
        {lastAutosave > 0 && (
          <Muted>{t("saves.autosaved", { time: new Date(lastAutosave).toLocaleTimeString(i18n.language) })}</Muted>
        )}
      </Card>
      {games.length === 0 && <Muted>{t("saves.empty")}</Muted>}
      {games.map((g) => {
        const isCurrent = g.id === currentId;
        return (
          <Card key={g.id} style={isCurrent ? { borderColor: colors.gold } : undefined}>
            {renaming?.id === g.id ? (
              <View>
                <TextInput
                  value={renaming.name}
                  onChangeText={(name) => setRenaming({ id: g.id, name })}
                  placeholder={t("saves.namePlaceholder")}
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                  autoFocus
                />
                <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
                  <Button
                    title={t("common.save")}
                    style={{ flex: 1 }}
                    disabled={!renaming.name.trim()}
                    onPress={() =>
                      run(async () => {
                        await renameGame(g.id, renaming.name);
                        setRenaming(null);
                      })
                    }
                  />
                  <Button title={t("common.cancel")} variant="ghost" style={{ flex: 1 }} onPress={() => setRenaming(null)} />
                </View>
              </View>
            ) : (
              <Text style={[styles.heading, { fontSize: 19, marginBottom: 2 }]}>
                {g.name}
                {isCurrent ? <Text style={{ color: colors.lime, fontSize: 14 }}>{`  · ${t("saves.current")}`}</Text> : null}
              </Text>
            )}
            <Text style={styles.text}>
              {g.view === "chat" || g.view === "scenario"
                ? [g.protagonistName, g.worldName, g.locationName].filter(Boolean).join(" · ")
                : t("saves.notStarted")}
            </Text>
            <Muted>
              {t("saves.turns", { count: g.turn })} · {t("saves.updated", { date: date(g.updatedAt) })}
            </Muted>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              {!isCurrent && (
                <Button title={t("saves.load")} style={{ flexGrow: 1 }} onPress={() => run(() => loadGame(g.id), true)} />
              )}
              <Button
                title={t("saves.rename")}
                variant="secondary"
                style={{ flexGrow: 1 }}
                onPress={() => setRenaming({ id: g.id, name: g.name })}
              />
              <Button
                title={t("saves.delete")}
                variant="ghost"
                style={{ flexGrow: 1 }}
                onPress={() =>
                  confirmDestructive(t("saves.deleteTitle"), t("saves.deleteConfirm", { name: g.name }), () =>
                    run(() => deleteGame(g.id)),
                  t("saves.delete"))
                }
              />
            </View>
          </Card>
        );
      })}
    </ScrollView>
  );
}
