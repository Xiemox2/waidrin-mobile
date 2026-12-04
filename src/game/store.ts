// SPDX-License-Identifier: AGPL-3.0-or-later
// Live Phase 2 data of the current game (memory, lorebook, cards), autosaved with
// the engine state into the current save slot (see controller.ts).

import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { StepId } from "@waidrin/engine";
import { defaultExtras } from "./memory";
import type { Injection } from "./memory";
import type { GameExtrasData } from "./types";

export const useGameExtras = create<GameExtrasData>()(
  persist(() => defaultExtras("en"), {
    name: "waidrin-mobile-extras",
    version: 1,
    storage: createJSONStorage(() => AsyncStorage),
    skipHydration: true,
    merge: (persisted, current) => ({ ...current, ...((persisted as Partial<GameExtrasData>) ?? {}) }),
  }),
);

export function getExtras(): GameExtrasData {
  return useGameExtras.getState();
}

export function updateExtras(fn: (e: GameExtrasData) => GameExtrasData): void {
  useGameExtras.setState(fn(useGameExtras.getState()), true);
}

export type AppStepId = StepId | "consolidatingMemory" | "retrievingMemory" | "researching" | "directing" | "compressingMemory";

/** Non-persisted runtime info (what the state machine is doing; debug panel). */
export interface RuntimeState {
  busy: boolean;
  stepId: AppStepId | null;
  lastInjection: (Injection & { at: number }) | null;
  lastConsolidationError: string;
  /** v0.6: last Director Mode error (Debug). */
  lastDirectorError: string;
  currentSaveId: string | null;
  currentSaveName: string;
  lastAutosave: number;
  history: { at: number; from: string; to: string; step?: string }[];
  /** v0.5: chunks retrieved from the vector memory for the turn being generated. */
  ragText: string;
  /** v0.5: notes from the game-mode tools for the turn being generated. */
  toolNotes: string;
  lastToolError: string;
}

export const useRuntime = create<RuntimeState>()(() => ({
  busy: false,
  stepId: null,
  lastInjection: null,
  lastConsolidationError: "",
  lastDirectorError: "",
  currentSaveId: null,
  currentSaveName: "",
  lastAutosave: 0,
  history: [],
  ragText: "",
  toolNotes: "",
  lastToolError: "",
}));

export function logTransition(from: string, to: string, step?: string): void {
  useRuntime.setState((s) => ({ history: [...s.history.slice(-29), { at: Date.now(), from, to, step }] }));
}
