// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6 automatic backups (pure): file names, when one is due and which old ones to delete.
// Only files whose name matches our own backup pattern are ever considered for rotation.

export interface BackupSettings {
  enabled: boolean;
  /** SAF folder chosen by the user ("" = not chosen yet). */
  folderUri: string;
  intervalHours: number;
  /** Backups kept per game (older ones are deleted). */
  keep: number;
  /** Only the open game, or every game. */
  scope: "current" | "all";
  lastAt: number;
  lastError: string;
}

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = { enabled: false, folderUri: "", intervalHours: 24, keep: 5, scope: "current", lastAt: 0, lastError: "" };

export const safeGameName = (name: string) => name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_").slice(0, 40) || "game";

const pad = (n: number) => String(n).padStart(2, "0");

/** "waidrin-backup-My_game-20261204-1305.zip" (local time). */
export function backupFileName(gameName: string, date = new Date()): string {
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `waidrin-backup-${safeGameName(gameName)}-${stamp}.zip`;
}

export function backupDue(s: Pick<BackupSettings, "enabled" | "folderUri" | "intervalHours" | "lastAt">, now = Date.now()): boolean {
  if (!s.enabled || !s.folderUri) return false;
  return now - (s.lastAt || 0) >= Math.max(1, s.intervalHours) * 3600_000;
}

/** File name of a SAF document URI ("content://…/document/primary%3ADownload%2Fx.zip" → "x.zip"). */
export function nameFromDocumentUri(uri: string): string {
  let decoded = uri;
  try {
    decoded = decodeURIComponent(uri);
  } catch {
    // keep as is
  }
  return decoded.split(/[/:]/).pop() ?? "";
}

/** Backups of `gameName` to delete so that only the newest `keep` remain. */
export function backupsToDelete(uris: string[], gameName: string, keep: number): string[] {
  const re = new RegExp(`^waidrin-backup-${safeGameName(gameName).replace(/[-]/g, "\\-")}-(\\d{8}-\\d{4})(?: ?\\(\\d+\\))?\\.zip$`);
  const ours = uris
    .map((uri) => ({ uri, m: nameFromDocumentUri(uri).match(re) }))
    .filter((x): x is { uri: string; m: RegExpMatchArray } => x.m !== null)
    .sort((a, b) => (a.m[1] < b.m[1] ? 1 : a.m[1] > b.m[1] ? -1 : 0));
  return ours.slice(Math.max(1, keep)).map((x) => x.uri);
}
