// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6 automatic backups: a game ZIP (same format as Export) into a folder the user chose,
// every N hours (checked after turns and at start-up), keeping the newest K per game.

import * as FileSystem from "expo-file-system/legacy";
import { getSettings } from "../settings/store";
import { bytesToBase64 } from "./cards";
import { gameZip, saves } from "./controller";
import { useRuntime } from "./store";
import { backupDue, backupFileName, backupsToDelete, type BackupSettings } from "./backup";

const SAF = FileSystem.StorageAccessFramework;
let running = false;

const setBackup = (patch: Partial<BackupSettings>) => getSettings().update((s) => ({ backup: { ...s.backup, ...patch } }));

/** Asks for the folder (Android picker). */
export async function chooseBackupFolder(): Promise<boolean> {
  const perm = await SAF.requestDirectoryPermissionsAsync();
  if (!perm.granted) return false;
  setBackup({ folderUri: perm.directoryUri });
  return true;
}

/** Writes the backups now. Returns the number of games saved. */
export async function backupNow(): Promise<number> {
  if (running) return 0;
  running = true;
  try {
    const s = getSettings().backup;
    if (!s.folderUri) throw new Error("No backup folder");
    const current = useRuntime.getState().currentSaveId;
    const list = await saves.list();
    const targets = s.scope === "all" ? list : list.filter((m) => m.id === current);
    let done = 0;
    for (const meta of targets) {
      const { zip } = await gameZip(meta.id);
      const name = backupFileName(meta.name);
      const uri = await SAF.createFileAsync(s.folderUri, name.replace(/\.zip$/, ""), "application/zip");
      await FileSystem.writeAsStringAsync(uri, bytesToBase64(zip), { encoding: FileSystem.EncodingType.Base64 });
      done++;
      // Rotation: only our own backup files of this game.
      const files = await SAF.readDirectoryAsync(s.folderUri);
      for (const old of backupsToDelete(files, meta.name, s.keep)) await FileSystem.deleteAsync(old, { idempotent: true }).catch(() => undefined);
    }
    setBackup({ lastAt: Date.now(), lastError: "" });
    return done;
  } catch (e) {
    setBackup({ lastError: e instanceof Error ? e.message : String(e) });
    throw e;
  } finally {
    running = false;
  }
}

/** Called after turns / at start-up: runs in the background when due; never throws. */
export function backupIfDue(): void {
  if (!backupDue(getSettings().backup)) return;
  backupNow().catch(() => undefined);
}
