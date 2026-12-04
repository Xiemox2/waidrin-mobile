// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1: what is being read aloud right now (for the 3D avatar's lip sync).

import { create } from "zustand";

export interface Speaking {
  id: number;
  text: string;
  /** Date.now() when the audio started. */
  startedAt: number;
  charsPerSecond: number;
  active: boolean;
}

export const useSpeaking = create<Speaking>(() => ({ id: 0, text: "", startedAt: 0, charsPerSecond: 14, active: false }));

export function startSpeaking(text: string, charsPerSecond: number): void {
  useSpeaking.setState((s) => ({ id: s.id + 1, text, startedAt: Date.now(), charsPerSecond, active: true }));
}

export function endSpeaking(): void {
  useSpeaking.setState((s) => (s.active ? { ...s, active: false } : s));
}
