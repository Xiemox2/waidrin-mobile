// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 Visual Novel assets on the phone: sprite library (documentDirectory/sprites/<key>/,
// shared by every game), backgrounds per location and character avatars (stored with the
// game as images, so they travel in the ZIP), card avatars (documentDirectory/avatars/).

import AsyncStorage from "@react-native-async-storage/async-storage";
import { useStateStore } from "@waidrin/engine";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { unzipSync } from "fflate";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { nameFromSafUri } from "../game/cardBatch";
import { base64ToBytes, bytesToBase64 } from "../game/cards";
import { getExtras, updateExtras, useGameExtras, useRuntime } from "../game/store";
import { makeId } from "../game/text";
import type { GameImage } from "../game/types";
import { imagesDir, imageUri } from "../images/service";
import { BLINK_EXPRESSIONS } from "../avatar/motion";
import { pickExpression } from "./emotion";
import { expressionOf, isSpriteFile, parseSpritePack, spriteKey } from "./sprites";

export interface SpriteSet {
  name: string;
  /** expression → file URI */
  files: Record<string, string>;
}

export const useSprites = create<{ sets: Record<string, SpriteSet> }>()(
  persist(() => ({ sets: {} as Record<string, SpriteSet> }), {
    name: "waidrin-mobile-sprites",
    version: 1,
    storage: createJSONStorage(() => AsyncStorage),
  }),
);

const spritesDir = () => `${FileSystem.documentDirectory}sprites/`;
const avatarsDir = () => `${FileSystem.documentDirectory}avatars/`;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

async function ensureDir(dir: string) {
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
}

const extOf = (name: string) => (name.toLowerCase().match(/\.(png|webp|jpe?g|gif)$/)?.[1] ?? "png").replace("jpeg", "jpg");

async function storeSprites(groups: Record<string, Record<string, string>>, read: (path: string) => Promise<Uint8Array>) {
  let images = 0;
  const sets = { ...useSprites.getState().sets };
  for (const [character, expressions] of Object.entries(groups)) {
    const key = spriteKey(character);
    const dir = `${spritesDir()}${key}/`;
    await ensureDir(dir);
    const files: Record<string, string> = { ...(sets[key]?.files ?? {}) };
    for (const [expr, path] of Object.entries(expressions)) {
      const target = `${dir}${spriteKey(expr)}.${extOf(path)}`;
      await FileSystem.writeAsStringAsync(target, bytesToBase64(await read(path)), { encoding: FileSystem.EncodingType.Base64 });
      files[expr] = target;
      images++;
    }
    sets[key] = { name: sets[key]?.name ?? character, files };
  }
  useSprites.setState({ sets });
  return { characters: Object.keys(groups), images };
}

/** Imports a sprite pack ZIP. `forName` names a flat pack (default: the ZIP name). */
export async function importSpriteZip(forName?: string): Promise<{ characters: string[]; images: number } | null> {
  const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: ["application/zip", "application/x-zip-compressed", "*/*"] });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  try {
    const files = unzipSync(base64ToBytes(await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 })));
    const fallback = forName?.trim() || (asset.name ?? "sprites").replace(/\.zip$/i, "");
    const groups = parseSpritePack(Object.keys(files), fallback);
    if (Object.keys(groups).length === 0) throw new Error("No images (png/webp/jpg/gif) in this ZIP");
    return await storeSprites(groups, async (p) => files[p]);
  } finally {
    FileSystem.deleteAsync(asset.uri, { idempotent: true }).catch(() => undefined);
  }
}

/** Imports a folder (Android SAF): images in it (one character) or one sub-folder per character. */
export async function importSpriteFolder(forName?: string): Promise<{ characters: string[]; images: number } | null> {
  const saf = FileSystem.StorageAccessFramework;
  const perm = await saf.requestDirectoryPermissionsAsync();
  if (!perm.granted) return null;
  const folderName = forName?.trim() || nameFromSafUri(perm.directoryUri) || "sprites";
  const entries = await saf.readDirectoryAsync(perm.directoryUri);
  const paths: string[] = [];
  const uriOf = new Map<string, string>();
  for (const uri of entries) {
    const name = nameFromSafUri(uri).split("/").pop() ?? "";
    if (isSpriteFile(name)) {
      paths.push(name);
      uriOf.set(name, uri);
    } else if (!name.includes(".")) {
      // Probably a sub-folder: one character per folder.
      try {
        for (const child of await saf.readDirectoryAsync(uri)) {
          const file = nameFromSafUri(child).split("/").pop() ?? "";
          if (!isSpriteFile(file)) continue;
          paths.push(`${name}/${file}`);
          uriOf.set(`${name}/${file}`, child);
        }
      } catch {
        // not a folder
      }
    }
  }
  const groups = parseSpritePack(paths, folderName);
  if (Object.keys(groups).length === 0) throw new Error("No images (png/webp/jpg/gif) in this folder");
  return storeSprites(groups, async (p) => base64ToBytes(await FileSystem.readAsStringAsync(uriOf.get(p) as string, { encoding: FileSystem.EncodingType.Base64 })));
}

export async function deleteSpriteSet(key: string): Promise<void> {
  await FileSystem.deleteAsync(`${spritesDir()}${key}/`, { idempotent: true });
  const sets = { ...useSprites.getState().sets };
  delete sets[key];
  useSprites.setState({ sets });
}

/** Sprite for a character and emotion (null if the character has no sprites). */
export function spriteFor(sets: Record<string, SpriteSet>, name: string, emotion: string): string | null {
  const set = sets[spriteKey(name)] ?? sets[spriteKey(name.split(" ")[0])];
  if (!set) return null;
  const expr = pickExpression(Object.keys(set.files), emotion);
  return expr ? set.files[expr] : null;
}

function setFor(sets: Record<string, SpriteSet>, name: string): SpriteSet | null {
  return sets[spriteKey(name)] ?? sets[spriteKey(name.split(" ")[0])] ?? null;
}

/** Expression names the character's sprite pack offers (blink frames excluded). */
export function spriteExpressions(sets: Record<string, SpriteSet>, name: string): string[] {
  const set = setFor(sets, name);
  return set ? Object.keys(set.files).filter((e) => !BLINK_EXPRESSIONS.includes(e.toLowerCase())) : [];
}

/** The "eyes closed" frame of the character's pack, if it has one (used for blinking). */
export function blinkSprite(sets: Record<string, SpriteSet>, name: string): string | null {
  const set = setFor(sets, name);
  if (!set) return null;
  const key = Object.keys(set.files).find((e) => BLINK_EXPRESSIONS.includes(e.toLowerCase()));
  return key ? set.files[key] : null;
}

/** Picks an image file and returns its bytes and extension. */
async function pickImage(): Promise<{ bytes: Uint8Array; ext: string } | null> {
  const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: IMAGE_TYPES });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  try {
    const bytes = base64ToBytes(await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 }));
    return { bytes, ext: extOf(asset.name ?? asset.mimeType?.replace("image/", ".") ?? "png") };
  } finally {
    FileSystem.deleteAsync(asset.uri, { idempotent: true }).catch(() => undefined);
  }
}

/** Adds an image to the current game (kind background / avatar), replacing an older one. */
export async function addGameImage(kind: "background" | "avatar", subject: string): Promise<boolean> {
  const saveId = useRuntime.getState().currentSaveId;
  if (!saveId) throw new Error("Save the game first");
  const picked = await pickImage();
  if (!picked) return false;
  const dir = imagesDir(saveId);
  await ensureDir(dir);
  const id = makeId("i");
  const file = `${id}.${picked.ext}`;
  await FileSystem.writeAsStringAsync(`${dir}${file}`, bytesToBase64(picked.bytes), { encoding: FileSystem.EncodingType.Base64 });
  const entry: GameImage = { id, file, kind, subject, prompt: "", backend: "import", width: 0, height: 0, createdAt: Date.now() };
  const old = (getExtras().images ?? []).filter((i) => i.kind === kind && i.subject === subject);
  updateExtras((e) => ({ ...e, images: [...(e.images ?? []).filter((i) => !(i.kind === kind && i.subject === subject)), entry] }));
  for (const o of old) await FileSystem.deleteAsync(`${dir}${o.file}`, { idempotent: true }).catch(() => undefined);
  return true;
}

/** Saves a card avatar (PNG bytes from the card, or a picked image). Returns its URI. */
export async function saveCardAvatar(cardId: string, bytes: Uint8Array, ext = "png"): Promise<string> {
  await ensureDir(avatarsDir());
  const uri = `${avatarsDir()}${cardId}.${ext}`;
  await FileSystem.writeAsStringAsync(uri, bytesToBase64(bytes), { encoding: FileSystem.EncodingType.Base64 });
  return `${uri}?v=${Date.now() % 100000}`;
}

export async function pickCardAvatar(cardId: string): Promise<string | null> {
  const picked = await pickImage();
  if (!picked) return null;
  return saveCardAvatar(cardId, picked.bytes, picked.ext);
}

export async function readAvatarBytes(uri: string): Promise<Uint8Array | null> {
  try {
    return base64ToBytes(await FileSystem.readAsStringAsync(uri.replace(/\?v=\d+$/, ""), { encoding: FileSystem.EncodingType.Base64 }));
  } catch {
    return null;
  }
}

export async function deleteCardAvatar(uri: string | undefined): Promise<void> {
  if (uri) await FileSystem.deleteAsync(uri.replace(/\?v=\d+$/, ""), { idempotent: true }).catch(() => undefined);
}

/**
 * Avatar of a character (game NPC, card or protagonist): neutral sprite → card avatar →
 * imported avatar image → generated character image. Reactive (a hook).
 */
export function useAvatar(name: string | null | undefined): string | null {
  const sets = useSprites((s) => s.sets);
  const cards = useGameExtras((s) => s.cards);
  const images = useGameExtras((s) => s.images);
  const saveId = useRuntime((s) => s.currentSaveId);
  if (!name) return null;
  const sprite = spriteFor(sets, name, "neutral");
  if (sprite) return sprite;
  const lower = name.toLowerCase();
  const card = cards.find((c) => c.avatar && (c.name.toLowerCase() === lower || c.nickname?.toLowerCase() === lower));
  if (card?.avatar) return card.avatar;
  if (!saveId) return null;
  const img = [...(images ?? [])].reverse().find((i) => (i.kind === "avatar" || i.kind === "character") && i.subject.toLowerCase() === lower);
  return img ? imageUri(saveId, img.file) : null;
}

/** Background for the current location: imported background → generated scene image. */
export function useBackground(): string | null {
  const images = useGameExtras((s) => s.images);
  const saveId = useRuntime((s) => s.currentSaveId);
  const location = useStateStore((s) => s.locations[s.protagonist.locationIndex]?.name);
  if (!saveId || !location) return null;
  const list = [...(images ?? [])].reverse();
  const img = list.find((i) => i.kind === "background" && i.subject === location) ?? list.find((i) => i.kind === "scene" && i.subject === location);
  return img ? imageUri(saveId, img.file) : null;
}

export { expressionOf };
