// SPDX-License-Identifier: AGPL-3.0-or-later
// "My games": save slots + autosave of the current game (engine state + extras).

import { mergeImportedChatMemory, useChatMemory } from "../chat/memoryStore";
import { foldKey } from "../chat/memory";
import { abort, getState, initialState, reset, useStateStore } from "@waidrin/engine";
import Constants from "expo-constants";
import { defaultToolsOn } from "../chat/toolsGate";
import { deleteVectorStore, indexCurrentGame, loadVectorStore, saveVectorStore } from "../rag/service";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { activateBackend } from "../backends";
import i18n from "../i18n";
import { imagesDir, imageUri } from "../images/service";
import { getSettings } from "../settings/store";
import {
  type ArchiveImage,
  archiveFileName,
  type ConflictChoice,
  exportGameZip,
  findConflict,
  type ImportedGame,
  type ImportOptions,
  importGameZip,
  uniqueName,
} from "./archive";
import { checkpointBeforeEvent, currentBranch, deleteBranch, forkAt, type Restore, renameBranch, switchBranch } from "./branches";
import { base64ToBytes, bytesToBase64 } from "./cards";
import type { Timeline } from "./types";
import { defaultExtras, type Lang } from "./memory";
import { type SaveData, SaveManager, type SaveMeta, snapshotEngine } from "./saves";
import { fileSaveStorage } from "./saveStorage";
import { getExtras, useGameExtras, useRuntime } from "./store";

export const saves = new SaveManager(fileSaveStorage);

const lang = (): Lang => (getState().language === "es" ? "es" : "en");

function currentData(): SaveData {
  return { version: 1, engine: snapshotEngine(getState()), extras: getExtras() };
}

async function setCurrent(meta: { id: string; name: string }) {
  await saves.setCurrentId(meta.id);
  useRuntime.setState({ currentSaveId: meta.id, currentSaveName: meta.name });
}

async function defaultName(): Promise<string> {
  const count = (await saves.list()).length;
  return i18n.t("saves.defaultName", { n: count + 1 });
}

// --- Autosave -------------------------------------------------------------------------

let timer: ReturnType<typeof setTimeout> | null = null;
let saving: Promise<void> = Promise.resolve();
let suspended = false;

/** Writes the current game into its slot now. */
export function flush(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const { currentSaveId, currentSaveName } = useRuntime.getState();
  if (!currentSaveId) return saving;
  const data = currentData();
  saving = saving
    .then(() => saves.save(currentSaveId, data, currentSaveName))
    .then(() => useRuntime.setState({ lastAutosave: Date.now() }))
    .catch((e) => console.warn("Autosave failed", e));
  return saving;
}

function schedule() {
  if (suspended) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    // Don't save half-generated turns; try again once the model is done.
    if (useRuntime.getState().busy) schedule();
    else flush();
  }, 1500);
}

let started = false;

/** Restores the current slot (or creates one from the existing game) and starts autosaving. */
export async function initSaves(): Promise<void> {
  const list = await saves.list();
  const currentId = await saves.getCurrentId();
  const current = list.find((m) => m.id === currentId);
  if (current) {
    useRuntime.setState({ currentSaveId: current.id, currentSaveName: current.name });
  } else {
    // First run of v0.2 (or the slot vanished): the game already in memory becomes a save.
    const meta = await saves.create(await defaultName(), currentData());
    await setCurrent(meta);
  }
  if (!started) {
    started = true;
    useStateStore.subscribe(schedule);
    useGameExtras.subscribe(schedule);
    useRuntime.subscribe((s, prev) => {
      if (prev.busy && !s.busy) schedule();
    });
  }
}

// --- Slot actions ----------------------------------------------------------------------

export function listGames(): Promise<SaveMeta[]> {
  return saves.list();
}

async function replaceLiveGame(apply: () => void) {
  suspended = true;
  try {
    abort();
    apply();
    activateBackend();
  } finally {
    suspended = false;
  }
}

export async function newGame(name?: string): Promise<void> {
  await flush();
  await replaceLiveGame(() => {
    reset();
    useGameExtras.setState(defaultExtras(lang()), true);
  });
  // reset() also resets the language; activateBackend() restored it, so use it for category names.
  // v0.5.1: tools start at the default chosen in Settings (only ever on through the warning);
  // the wizard's first screen can change it for this game.
  useGameExtras.setState({ ...defaultExtras(lang()), toolsEnabled: defaultToolsOn(getSettings().gameTools) }, true);
  const meta = await saves.create(name?.trim() || (await defaultName()), currentData());
  await setCurrent(meta);
}

export async function loadGame(id: string): Promise<void> {
  if (id === useRuntime.getState().currentSaveId) return;
  await flush();
  const data = await saves.load(id);
  const meta = (await saves.list()).find((m) => m.id === id);
  await replaceLiveGame(() => {
    getState().set({ ...initialState, ...data.engine, apiKey: "" });
    useGameExtras.setState({ ...defaultExtras(data.engine.language === "es" ? "es" : "en"), ...data.extras }, true);
  });
  await setCurrent({ id, name: meta?.name ?? "?" });
}

export async function renameGame(id: string, name: string): Promise<void> {
  await saves.rename(id, name);
  if (id === useRuntime.getState().currentSaveId) useRuntime.setState({ currentSaveName: name.trim() });
}

/** Deletes a slot. Deleting the current game switches to the most recent other one (or a new game). */
export async function deleteGame(id: string): Promise<void> {
  const isCurrent = id === useRuntime.getState().currentSaveId;
  if (isCurrent && timer) {
    clearTimeout(timer);
    timer = null;
  }
  await saving;
  await saves.remove(id);
  await FileSystem.deleteAsync(imagesDir(id), { idempotent: true }).catch(() => undefined);
  await deleteVectorStore(id).catch(() => undefined);
  if (isCurrent) {
    useRuntime.setState({ currentSaveId: null });
    const rest = await saves.list();
    if (rest.length > 0) await loadGame(rest[0].id);
    else await newGame();
  }
}

// --- Branches / time travel (v0.4) -----------------------------------------------------

async function applyRestore(timeline: Timeline, restore: Restore): Promise<void> {
  await replaceLiveGame(() => {
    getState().set({ ...initialState, ...restore.engine, apiKey: "" });
    useGameExtras.setState({ ...getExtras(), ...restore.extras, timeline }, true);
  });
  await flush();
  void indexCurrentGame(); // v0.5: drop / re-embed chunks of the other branch
}

/** Goes back to just before the action at `eventIndex`, in a new branch. */
export async function travelBackTo(eventIndex: number): Promise<void> {
  const timeline = getExtras().timeline;
  if (!timeline) throw new Error(i18n.t("branches.noCheckpoints"));
  const index = checkpointBeforeEvent(currentBranch(timeline), eventIndex);
  if (index < 0) throw new Error(i18n.t("branches.tooOld"));
  const name = i18n.t("branches.defaultName", { n: timeline.branches.length + 1 });
  const { timeline: next, restore } = forkAt(timeline, index, name);
  await applyRestore(next, restore);
}

export async function goToBranch(branchId: string): Promise<void> {
  const timeline = getExtras().timeline;
  if (!timeline || timeline.currentBranchId === branchId) return;
  const { timeline: next, restore } = switchBranch(timeline, branchId);
  await applyRestore(next, restore);
}

export function renameBranchById(branchId: string, name: string): void {
  const t = getExtras().timeline;
  if (t) useGameExtras.setState({ ...getExtras(), timeline: renameBranch(t, branchId, name) }, true);
}

export function deleteBranchById(branchId: string): void {
  const t = getExtras().timeline;
  if (t) useGameExtras.setState({ ...getExtras(), timeline: deleteBranch(t, branchId) }, true);
}

// --- Export / import as ZIP (v0.4) --------------------------------------------------------

async function readImages(saveId: string, data: SaveData): Promise<ArchiveImage[]> {
  const out: ArchiveImage[] = [];
  for (const img of data.extras.images ?? []) {
    const uri = imageUri(saveId, img.file);
    const info = await FileSystem.getInfoAsync(uri);
    if (info.exists) {
      out.push({ file: img.file, bytes: base64ToBytes(await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 })) });
    }
  }
  return out;
}

async function ensureExportDir(): Promise<string> {
  const current = getSettings().exportDirUri;
  if (current) {
    try {
      await FileSystem.StorageAccessFramework.readDirectoryAsync(current);
      return current;
    } catch {
      // permission lost: ask again
    }
  }
  const perm = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!perm.granted) throw new Error(i18n.t("transfer.noFolder"));
  getSettings().update(() => ({ exportDirUri: perm.directoryUri }));
  return perm.directoryUri;
}

/**
 * v0.6.1: the Chat / Agent memory that travels with a game: the user memory and the
 * memory of the characters whose cards are in the game (all characters if it has none).
 */
function chatMemoryForExport(data: SaveData): unknown {
  const mem = useChatMemory.getState().data;
  if (mem.user.length === 0 && Object.keys(mem.characters).length === 0) return null;
  const names = new Set((data.extras.cards ?? []).map((c) => foldKey(c.name)));
  const characters = names.size ? Object.fromEntries(Object.entries(mem.characters).filter(([k]) => names.has(k))) : mem.characters;
  return { ...mem, characters };
}

/** The game ZIP (same format as Export; used by Export and by LAN sync). */
export async function gameZip(id: string): Promise<{ zip: Uint8Array; meta: SaveMeta }> {
  if (id === useRuntime.getState().currentSaveId) await flush();
  const data = await saves.load(id);
  const meta = (await saves.list()).find((m) => m.id === id);
  if (!meta) throw new Error("Save not found");
  const zip = exportGameZip({
    meta,
    data,
    images: await readImages(id, data),
    appVersion: Constants.expoConfig?.version ?? "?",
    vectorStore: await loadVectorStore(id),
    chatMemory: chatMemoryForExport(data),
  });
  return { zip, meta };
}

/** v0.5: writes any file (lorebook JSON, card JSON/PNG…) into the export folder. Returns its name. */
export async function exportBytes(fileName: string, mime: string, bytes: Uint8Array): Promise<string> {
  const dir = await ensureExportDir();
  const base = fileName.replace(/\.[a-z0-9]+$/i, "");
  const uri = await FileSystem.StorageAccessFramework.createFileAsync(dir, base, mime);
  await FileSystem.writeAsStringAsync(uri, bytesToBase64(bytes), { encoding: FileSystem.EncodingType.Base64 });
  return fileName;
}

/** Exports a save as ZIP into the chosen folder (Download by default). Returns the file name. */
export async function exportGame(id: string): Promise<string> {
  const { zip, meta } = await gameZip(id);
  const dir = await ensureExportDir();
  const name = archiveFileName(meta.name);
  const uri = await FileSystem.StorageAccessFramework.createFileAsync(dir, name.replace(/\.zip$/, ""), "application/zip");
  await FileSystem.writeAsStringAsync(uri, bytesToBase64(zip), { encoding: FileSystem.EncodingType.Base64 });
  return name;
}

/** Lets the user pick a ZIP and reads it (nothing is written yet). */
export async function pickGameZip(options: ImportOptions): Promise<ImportedGame | null> {
  const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: ["application/zip", "application/x-zip-compressed", "application/octet-stream", "*/*"] });
  if (result.canceled || !result.assets?.[0]) return null;
  const uri = result.assets[0].uri;
  try {
    return importGameZip(base64ToBytes(await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 })), options);
  } finally {
    FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
  }
}

export async function importConflict(game: ImportedGame): Promise<SaveMeta | undefined> {
  return findConflict(await saves.list(), game);
}

async function writeImages(saveId: string, images: ArchiveImage[]) {
  if (images.length === 0) return;
  const dir = imagesDir(saveId);
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  for (const img of images) {
    await FileSystem.writeAsStringAsync(`${dir}${img.file}`, bytesToBase64(img.bytes), { encoding: FileSystem.EncodingType.Base64 });
  }
}

/**
 * Stores an imported game. Without a conflict it becomes a new save. With one:
 * replace it, import under a new name, or first export the existing one to Downloads
 * and then replace it.
 */
/** Replaces (or creates) the slot `id` with an imported game; reloads it if it is the open one. */
async function writeIntoSlot(id: string, name: string, game: ImportedGame): Promise<SaveMeta> {
  const isCurrent = id === useRuntime.getState().currentSaveId;
  if (isCurrent && timer) {
    clearTimeout(timer);
    timer = null;
  }
  await saving;
  await FileSystem.deleteAsync(imagesDir(id), { idempotent: true });
  await saves.save(id, game.data, name);
  await writeImages(id, game.images);
  await deleteVectorStore(id);
  if (game.vectorStore) await saveVectorStore(id, game.vectorStore);
  if (isCurrent) {
    useRuntime.setState({ currentSaveId: null });
    await loadGame(id);
  }
  return (await saves.list()).find((m) => m.id === id) as SaveMeta;
}

/** v0.5 LAN sync: stores a game received from another device under the same id (or as a copy). */
export async function storeSyncedGame(id: string, name: string, zip: Uint8Array, asCopy: boolean, copySuffix = ""): Promise<SaveMeta> {
  if (useRuntime.getState().busy) throw new Error(i18n.t("saves.busy"));
  const game = importGameZip(zip);
  if (game.chatMemory) mergeImportedChatMemory(game.chatMemory);
  if (asCopy) {
    const meta = await saves.create(uniqueName(await saves.list(), `${name}${copySuffix}`), game.data);
    await writeImages(meta.id, game.images);
    if (game.vectorStore) await saveVectorStore(meta.id, game.vectorStore);
    return meta;
  }
  return writeIntoSlot(id, name, game);
}

export async function storeImportedGame(game: ImportedGame, choice: ConflictChoice | null): Promise<SaveMeta> {
  if (game.chatMemory) mergeImportedChatMemory(game.chatMemory);
  const list = await saves.list();
  const conflict = choice ? findConflict(list, game) : undefined;
  if (conflict && (choice === "replace" || choice === "exportThenReplace")) {
    if (choice === "exportThenReplace") await exportGame(conflict.id);
    return writeIntoSlot(conflict.id, conflict.name, game);
  }
  const meta = await saves.create(uniqueName(list, game.name), game.data);
  await writeImages(meta.id, game.images);
  if (game.vectorStore) await saveVectorStore(meta.id, game.vectorStore);
  return meta;
}
