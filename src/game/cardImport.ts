// SPDX-License-Identifier: AGPL-3.0-or-later
// Picks Character Card files (PNG or JSON): one, many (multi-select) or a whole folder (SAF).

import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { type CardBatchResult, type CardSource, importCardBatch, isCardFileName, nameFromSafUri } from "./cardBatch";
import { saveCardAvatar } from "../vn/library";
import { base64ToBytes, isPng, parseCardFile } from "./cards";
import type { CharacterCard } from "./types";

const CARD_TYPES = ["image/png", "application/json", "text/plain", "application/octet-stream", "*/*"];

async function readBytes(uri: string): Promise<Uint8Array> {
  return base64ToBytes(await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 }));
}

export async function pickCharacterCard(): Promise<CharacterCard | null> {
  const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: CARD_TYPES });
  if (result.canceled || !result.assets?.[0]) return null;
  const uri = result.assets[0].uri;
  try {
    const bytes = await readBytes(uri);
    const card = parseCardFile(bytes);
    await keepAvatar(card, bytes);
    return card;
  } finally {
    FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
  }
}

/** v0.5: a PNG card is also the character's avatar. */
async function keepAvatar(card: CharacterCard, bytes: Uint8Array): Promise<void> {
  if (!isPng(bytes)) return;
  try {
    card.avatar = await saveCardAvatar(card.id, bytes);
  } catch {
    // no avatar, the card still works
  }
}

type Progress = (done: number, total: number, current: string) => void;

/** Multi-select in the system file picker. Returns null if cancelled. */
export async function pickManyCards(existing: CharacterCard[], onProgress?: Progress): Promise<CardBatchResult | null> {
  // The picker copies the files into the app cache (file:// URIs, readable from any provider,
  // e.g. Downloads or Drive). Each copy is deleted right after it is parsed.
  const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: CARD_TYPES });
  if (result.canceled || !result.assets?.length) return null;
  const sources: CardSource[] = result.assets.map((asset) => ({
    name: asset.name || nameFromSafUri(asset.uri),
    read: async () => {
      try {
        return await readBytes(asset.uri);
      } finally {
        FileSystem.deleteAsync(asset.uri, { idempotent: true }).catch(() => undefined);
      }
    },
  }));
  return importCardBatch(sources, existing, onProgress, keepAvatar);
}

/** Lets the user grant access to a folder (Android SAF) and imports every .json/.png in it. */
export async function pickCardFolder(existing: CharacterCard[], onProgress?: Progress): Promise<CardBatchResult | null> {
  const saf = FileSystem.StorageAccessFramework;
  const permission = await saf.requestDirectoryPermissionsAsync();
  if (!permission.granted) return null;
  const uris = await saf.readDirectoryAsync(permission.directoryUri);
  const sources: CardSource[] = uris
    .map((uri) => ({ uri, name: nameFromSafUri(uri) }))
    .filter((f) => isCardFileName(f.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((f) => ({ name: f.name, read: () => readBytes(f.uri) }));
  return importCardBatch(sources, existing, onProgress, keepAvatar);
}
