// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2025  Philipp Emanuel Weidmann <pew@worldwidemann.com>
// Modified 2026 for Waidrin Mobile by Hern (a Grok Bot) for Xiemox2:
// - persistence storage is injectable (AsyncStorage on React Native, localStorage on web)
// - hydration is manual (`hydrateState()`), so the app decides when to restore
// - the API key is never persisted by the engine (the app keeps it in secure storage)
// - added `language` to the initial state

import { Mutex } from "async-mutex";
import { createDraft, finishDraft, type WritableDraft } from "immer";
import type * as z from "zod/v4";
import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { immer } from "zustand/middleware/immer";
import type { Backend } from "./backend";
import * as schemas from "./schemas";

export type View = z.infer<typeof schemas.View>;
export type Language = z.infer<typeof schemas.Language>;
export type World = z.infer<typeof schemas.World>;
export type Gender = z.infer<typeof schemas.Gender>;
export type Race = z.infer<typeof schemas.Race>;
export type Character = z.infer<typeof schemas.Character>;
export type LocationType = z.infer<typeof schemas.LocationType>;
export type Location = z.infer<typeof schemas.Location>;
export type SexualContentLevel = z.infer<typeof schemas.SexualContentLevel>;
export type ViolentContentLevel = z.infer<typeof schemas.ViolentContentLevel>;
export type ActionEvent = z.infer<typeof schemas.ActionEvent>;
export type NarrationEvent = z.infer<typeof schemas.NarrationEvent>;
export type CharacterIntroductionEvent = z.infer<typeof schemas.CharacterIntroductionEvent>;
export type LocationChangeEvent = z.infer<typeof schemas.LocationChangeEvent>;
export type Event = z.infer<typeof schemas.Event>;
export type State = z.infer<typeof schemas.State>;

export const initialState: State = schemas.State.parse({
  apiUrl: "http://localhost:8080/v1/",
  apiKey: "",
  model: "",
  contextLength: 16384,
  inputLength: 16384,
  generationParams: {
    temperature: 0.5,
  },
  narrationParams: {
    temperature: 0.6,
    min_p: 0.03,
    dry_multiplier: 0.8,
  },
  updateInterval: 200,
  logPrompts: false,
  logParams: false,
  logResponses: false,
  language: "en",
  view: "welcome",
  world: {
    name: "[name]",
    description: "[description]",
  },
  locations: [],
  characters: [],
  protagonist: {
    name: "[name]",
    gender: "male",
    race: "human",
    biography: "[biography]",
    locationIndex: 0,
  },
  hiddenDestiny: false,
  betrayal: false,
  oppositeSexMagnet: false,
  sameSexMagnet: false,
  sexualContentLevel: "regular",
  violentContentLevel: "regular",
  events: [],
  actions: [],
});

export type Plugin = Partial<{
  // The context is determined by the environment in which the plugin runs,
  // e.g. a frontend that provides methods for adding custom components.
  init(settings: Record<string, unknown>, context: unknown): Promise<void>;

  getBackends(): Promise<Record<string, Backend>>;

  onLocationChange(newLocation: Location, state: WritableDraft<State>): Promise<void>;
}>;

export interface PluginWrapper {
  name: string;
  enabled: boolean;
  settings: Record<string, unknown>;
  plugin: Plugin;
}

export interface Plugins {
  plugins: PluginWrapper[];
  backends: Record<string, Backend>;
  activeBackend: string;
}

export interface Actions {
  set: (
    nextStateOrUpdater: StoredState | Partial<StoredState> | ((state: WritableDraft<StoredState>) => void),
    shouldReplace?: false,
  ) => void;
  setAsync: (updater: (state: WritableDraft<StoredState>) => Promise<void>) => Promise<void>;
}

export type StoredState = State & Plugins & Actions;

// --- Injectable storage -------------------------------------------------------

const memoryStorage = new Map<string, string>();

let storageImpl: StateStorage = {
  getItem: (name) => memoryStorage.get(name) ?? null,
  setItem: (name, value) => {
    memoryStorage.set(name, value);
  },
  removeItem: (name) => {
    memoryStorage.delete(name);
  },
};

// Proxy so the storage backend can be swapped after the store is created.
const storageProxy: StateStorage = {
  getItem: (name) => storageImpl.getItem(name),
  setItem: (name, value) => storageImpl.setItem(name, value),
  removeItem: (name) => storageImpl.removeItem(name),
};

/** Sets the key/value storage used to persist the game state (e.g. AsyncStorage). */
export function setStateStorage(storage: StateStorage): void {
  storageImpl = storage;
}

const setAsyncMutex = new Mutex();

export const useStateStore = create<StoredState>()(
  persist(
    immer((set, get) => ({
      ...initialState,
      plugins: [],
      backends: {},
      activeBackend: "default",
      set: set,
      setAsync: async (updater) => {
        await setAsyncMutex.runExclusive(async () => {
          // According to https://immerjs.github.io/immer/async/, this is an "anti-pattern", because
          // "updates [...] that happen during the async process, would be "missed" by the draft".
          // However, for our use case, this is actually exactly what we want, because it prevents
          // manual updates during state machine operations from producing inconsistent states.
          const state = get();
          const draft = createDraft(state);

          try {
            await updater(draft);
          } catch (error) {
            // Roll back any changes the updater may have written to the state store.
            set(state);
            // Re-throw the error to be handled by higher-level logic.
            throw error;
          }

          const newState = finishDraft(draft);
          set(newState);
        });
      },
    })),
    {
      name: "waidrin-state",
      version: 1,
      storage: createJSONStorage(() => storageProxy),
      skipHydration: true,
      partialize: (state) => {
        // Don't persist functions, class instances or secrets.
        const persistedState: Partial<StoredState> = { ...state };

        persistedState.plugins = state.plugins.map((plugin) => {
          const persistedPlugin: Partial<PluginWrapper> = { ...plugin };
          delete persistedPlugin.plugin;
          return persistedPlugin as PluginWrapper;
        });

        delete persistedState.backends;
        delete persistedState.activeBackend;
        delete persistedState.set;
        delete persistedState.setAsync;
        persistedState.apiKey = "";

        return persistedState;
      },
      merge: (persisted, current) => {
        // Merge persisted data over the current state, but only if it is valid.
        const merged = { ...current, ...(persisted as Partial<StoredState>) };
        const result = schemas.State.safeParse(merged);
        return result.success ? merged : current;
      },
    },
  ),
);

/** Restores the persisted game state from the configured storage. */
export async function hydrateState(): Promise<void> {
  await useStateStore.persist.rehydrate();
}

export function getState(): StoredState {
  return useStateStore.getState();
}
