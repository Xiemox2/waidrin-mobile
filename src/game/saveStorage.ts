// SPDX-License-Identifier: AGPL-3.0-or-later
// Save slots are JSON files in the app's private documents folder (saves/), not in
// AsyncStorage, whose Android database is limited to a few MB.

import * as FileSystem from "expo-file-system/legacy";
import type { SaveStorage } from "./saves";

const fileFor = (d: string, key: string) => `${d}${key.replace(/[^\w.-]+/g, "_")}.json`;

/** JSON files in documentDirectory/<folder>/ (saves/ for games, chats/ for Chat mode). */
export function makeFileStorage(folder: string): SaveStorage {
  const dir = () => `${FileSystem.documentDirectory}${folder}/`;
  let ensured = false;
  async function ensureDir(): Promise<string> {
    const d = dir();
    if (!ensured) {
      const info = await FileSystem.getInfoAsync(d);
      if (!info.exists) await FileSystem.makeDirectoryAsync(d, { intermediates: true });
      ensured = true;
    }
    return d;
  }
  return {
    async read(key) {
      const path = fileFor(await ensureDir(), key);
      const info = await FileSystem.getInfoAsync(path);
      if (!info.exists) return null;
      return FileSystem.readAsStringAsync(path);
    },
    async write(key, value) {
      const d = await ensureDir();
      const path = fileFor(d, key);
      // Write to a temporary file first so a crash never leaves a half-written save.
      await FileSystem.writeAsStringAsync(`${path}.tmp`, value);
      await FileSystem.moveAsync({ from: `${path}.tmp`, to: path });
    },
    async remove(key) {
      await FileSystem.deleteAsync(fileFor(await ensureDir(), key), { idempotent: true });
    },
  };
}

export const fileSaveStorage: SaveStorage = makeFileStorage("saves");
