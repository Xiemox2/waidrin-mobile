// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5.1 gesture keyframes for the 2D avatar (pure data; the component plays them with
// React Native's Animated). Every gesture ends back at rest (0, 0, 0°, scale 1).

import type { GestureName } from "./tags";

export interface Keyframe {
  /** Offsets in dp, rotation in degrees. */
  dx: number;
  dy: number;
  rot: number;
  scale: number;
  ms: number;
}

const k = (ms: number, dx = 0, dy = 0, rot = 0, scale = 1): Keyframe => ({ ms, dx, dy, rot, scale });

export const GESTURE_KEYFRAMES: Record<GestureName, Keyframe[]> = {
  nod: [k(140, 0, 10, 0, 1), k(140, 0, 0), k(140, 0, 10, 0, 1), k(180, 0, 0)],
  shake: [k(100, -12, 0, -3), k(130, 12, 0, 3), k(130, -10, 0, -2), k(130, 8, 0, 2), k(120, 0, 0)],
  jump: [k(180, 0, -46, 0, 1.03), k(170, 0, 0, 0, 0.98), k(90, 0, 0, 0, 1)],
  tremble: [k(45, -4, 0), k(45, 4, 0), k(45, -4, 0), k(45, 4, 0), k(45, -3, 0), k(45, 3, 0), k(45, -2, 0), k(60, 0, 0)],
  bow: [k(260, 0, 22, 4, 0.99), k(320, 0, 22, 4, 0.99), k(280, 0, 0)],
  lean: [k(260, 12, 0, 5), k(420, 12, 0, 5), k(260, 0, 0)],
  // v0.6.1 (the 3D avatar raises its arm; the 2D one wiggles).
  wave: [k(120, 0, 0, -4), k(140, 0, 0, 4), k(140, 0, 0, -4), k(140, 0, 0, 4), k(120, 0, 0)],
};

export const gestureDuration = (g: GestureName) => GESTURE_KEYFRAMES[g].reduce((n, f) => n + f.ms, 0);

/** Idle breathing: scale / lift per half cycle. */
export const BREATH = { ms: 1900, lift: 3, scale: 0.012 };
/** Talking while text streams: a small bob. */
export const TALK = { ms: 260, lift: 4, scale: 0.01 };
/** Blink: only with a sprite called one of these (eyes closed). */
export const BLINK_EXPRESSIONS = ["blink", "eyes_closed", "closed_eyes", "closed"];

/** Next blink delay in ms (3-6.5 s), from a 0..1 random number. */
export const blinkDelay = (r: number) => 3000 + Math.round(r * 3500);
