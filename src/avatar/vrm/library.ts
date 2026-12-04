// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1 VRM files on the phone: per card (documentDirectory/vrm/<cardId>.vrm, used in
// Chat / Agent) and per game character (a GameImage of kind "vrm" in the save's image
// folder, so it travels in the game ZIP and LAN sync). Files are copied, never loaded
// into JS memory here.

import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { getExtras, updateExtras, useGameExtras, useRuntime } from "../../game/store";
import { makeId } from "../../game/text";
import type { GameImage } from "../../game/types";
import { imagesDir, imageUri } from "../../images/service";

const vrmDir = () => `${FileSystem.documentDirectory}vrm/`;
const MAX_VRM_BYTES = 120 * 1024 * 1024;

async function ensureDir(dir: string) {
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
}

/** Lets the user pick a .vrm and copies it to `target`. Returns false when cancelled. */
async function pickVrmTo(target: string): Promise<boolean> {
  const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: ["model/gltf-binary", "application/octet-stream", "*/*"] });
  if (result.canceled || !result.assets?.[0]) return false;
  const asset = result.assets[0];
  try {
    const name = (asset.name ?? "").toLowerCase();
    if (name && !name.endsWith(".vrm") && !name.endsWith(".glb")) throw new Error("Choose a .vrm file");
    if ((asset.size ?? 0) > MAX_VRM_BYTES) throw new Error("The .vrm is too big (max 120 MB)");
    const head = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64, position: 0, length: 3 });
    if (head !== "Z2xU") throw new Error("Not a VRM / glTF binary file"); // "glT"
    await FileSystem.deleteAsync(target, { idempotent: true });
    await FileSystem.copyAsync({ from: asset.uri, to: target });
    return true;
  } finally {
    FileSystem.deleteAsync(asset.uri, { idempotent: true }).catch(() => undefined);
  }
}

/** Picks a VRM for a card. Returns its URI (null = cancelled). */
export async function pickCardVrm(cardId: string): Promise<string | null> {
  await ensureDir(vrmDir());
  const uri = `${vrmDir()}${cardId.replace(/[^\w-]/g, "_")}.vrm`;
  return (await pickVrmTo(uri)) ? uri : null;
}

export async function deleteCardVrm(uri: string | undefined): Promise<void> {
  if (uri) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
}

/** Picks a VRM for a character of the current game (replaces an older one). */
export async function addGameVrm(subject: string): Promise<boolean> {
  const saveId = useRuntime.getState().currentSaveId;
  if (!saveId) throw new Error("Save the game first");
  const dir = imagesDir(saveId);
  await ensureDir(dir);
  const id = makeId("v");
  const file = `${id}.vrm`;
  if (!(await pickVrmTo(`${dir}${file}`))) return false;
  const entry: GameImage = { id, file, kind: "vrm", subject, prompt: "", backend: "import", width: 0, height: 0, createdAt: Date.now() };
  const old = (getExtras().images ?? []).filter((i) => i.kind === "vrm" && i.subject === subject);
  updateExtras((e) => ({ ...e, images: [...(e.images ?? []).filter((i) => !(i.kind === "vrm" && i.subject === subject)), entry] }));
  for (const o of old) await FileSystem.deleteAsync(`${dir}${o.file}`, { idempotent: true }).catch(() => undefined);
  return true;
}

export async function removeGameVrm(subject: string): Promise<void> {
  const saveId = useRuntime.getState().currentSaveId;
  const old = (getExtras().images ?? []).filter((i) => i.kind === "vrm" && i.subject === subject);
  updateExtras((e) => ({ ...e, images: (e.images ?? []).filter((i) => !(i.kind === "vrm" && i.subject === subject)) }));
  if (saveId) for (const o of old) await FileSystem.deleteAsync(`${imagesDir(saveId)}${o.file}`, { idempotent: true }).catch(() => undefined);
}

/** The VRM for a character: `cardVrm` (a chat's card) → the game's one → a card of the game with that name. */
export function useVrm(name: string | null | undefined, cardVrm?: string | null): string | null {
  const images = useGameExtras((s) => s.images);
  const cards = useGameExtras((s) => s.cards);
  const saveId = useRuntime((s) => s.currentSaveId);
  if (cardVrm) return cardVrm;
  if (!name) return null;
  const lower = name.toLowerCase();
  const img = saveId ? [...(images ?? [])].reverse().find((i) => i.kind === "vrm" && i.subject.toLowerCase() === lower) : undefined;
  if (img && saveId) return imageUri(saveId, img.file);
  const card = cards.find((c) => c.vrm && (c.name.toLowerCase() === lower || c.nickname?.toLowerCase() === lower));
  return card?.vrm ?? null;
}
