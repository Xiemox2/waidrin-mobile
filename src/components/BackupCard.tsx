// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6: automatic backup settings (Saves screen).

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Text } from "react-native";
import { errorMessage } from "./confirm";
import { Button, Card, Heading, Muted, NumberField, Segmented, Toggle } from "./ui";
import type { BackupSettings } from "../game/backup";
import { backupNow, chooseBackupFolder } from "../game/backupService";
import { useSettings } from "../settings/store";
import { colors } from "../theme";

export function BackupCard() {
  const { t, i18n } = useTranslation();
  const b = useSettings((s) => s.backup);
  const update = useSettings((s) => s.update);
  const [working, setWorking] = useState(false);
  const set = (patch: Partial<BackupSettings>) => update((s) => ({ backup: { ...s.backup, ...patch } }));
  const folder = b.folderUri ? decodeURIComponent(b.folderUri).split(/[:/]/).slice(-2).join("/") : t("backup.noFolder");
  return (
    <Card>
      <Heading>{t("backup.title")}</Heading>
      <Muted>{t("backup.intro")}</Muted>
      <Toggle
        label={t("backup.enabled")}
        value={b.enabled}
        onChange={async (enabled) => {
          if (enabled && !b.folderUri && !(await chooseBackupFolder())) return;
          set({ enabled });
        }}
      />
      <Muted>{t("backup.folder", { folder })}</Muted>
      <Button title={t("backup.chooseFolder")} variant="secondary" onPress={() => chooseBackupFolder().catch(() => undefined)} />
      <NumberField label={t("backup.interval")} value={b.intervalHours} onChange={(n) => set({ intervalHours: Math.max(1, Math.min(24 * 30, n)) })} />
      <NumberField label={t("backup.keep")} value={b.keep} onChange={(n) => set({ keep: Math.max(1, Math.min(50, n)) })} />
      <Segmented<BackupSettings["scope"]>
        value={b.scope}
        onChange={(scope) => set({ scope })}
        options={[
          { value: "current", label: t("backup.scopeCurrent") },
          { value: "all", label: t("backup.scopeAll") },
        ]}
      />
      <Muted>{b.lastAt ? t("backup.last", { date: new Date(b.lastAt).toLocaleString(i18n.language) }) : t("backup.never")}</Muted>
      {b.lastError ? <Text style={{ color: colors.red }}>{b.lastError}</Text> : null}
      <Button
        title={t("backup.now")}
        loading={working}
        disabled={!b.folderUri}
        onPress={async () => {
          setWorking(true);
          try {
            const n = await backupNow();
            Alert.alert(t("backup.title"), t("backup.done", { count: n }));
          } catch (e) {
            Alert.alert(t("common.error"), errorMessage(e));
          } finally {
            setWorking(false);
          }
        }}
      />
    </Card>
  );
}
