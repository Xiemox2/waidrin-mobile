// SPDX-License-Identifier: AGPL-3.0-or-later
// Picks a Character Card file (PNG or JSON) and parses it.

import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { base64ToBytes, parseCardFile } from "./cards";
import type { CharacterCard } from "./types";

export async function pickCharacterCard(): Promise<CharacterCard | null> {
  const result = await DocumentPicker.getDocumentAsync({
    copyToCacheDirectory: true,
    type: ["image/png", "application/json", "text/plain", "application/octet-stream", "*/*"],
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const uri = result.assets[0].uri;
  try {
    const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    return parseCardFile(base64ToBytes(b64));
  } finally {
    FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
  }
}
