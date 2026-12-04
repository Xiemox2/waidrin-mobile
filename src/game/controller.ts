// SPDX-License-Identifier: AGPL-3.0-or-later
// "My games": save slots + autosave of the current game (engine state + extras).

import { abort, getState, initialState, reset, useStateStore } from "@waidrin/engine";
import { activateBackend } from "../backends";
import i18n from "../i18n";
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
  useGameExtras.setState(defaultExtras(lang()), true);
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
  if (isCurrent) {
    useRuntime.setState({ currentSaveId: null });
    const rest = await saves.list();
    if (rest.length > 0) await loadGame(rest[0].id);
    else await newGame();
  }
}
