// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1 3D avatar logic (pure): app expression names → VRM expression weights, and an
// approximate lip-sync timeline (visemes) from the text being read aloud.

export const VRM_PRESETS = ["happy", "angry", "sad", "relaxed", "surprised"] as const;
export type VrmPreset = (typeof VRM_PRESETS)[number];
export type VrmWeights = Partial<Record<VrmPreset, number>>;

const MAP: Record<string, VrmWeights> = {
  neutral: {},
  joy: { happy: 1 },
  happy: { happy: 1 },
  amusement: { happy: 0.8 },
  excitement: { happy: 0.9, surprised: 0.2 },
  love: { happy: 0.7, relaxed: 0.3 },
  gratitude: { happy: 0.6, relaxed: 0.3 },
  pride: { happy: 0.6 },
  optimism: { happy: 0.6 },
  admiration: { happy: 0.5, surprised: 0.2 },
  approval: { happy: 0.5 },
  desire: { relaxed: 0.5, happy: 0.3 },
  caring: { relaxed: 0.7 },
  relief: { relaxed: 0.8 },
  relaxed: { relaxed: 1 },
  calm: { relaxed: 0.8 },
  anger: { angry: 1 },
  angry: { angry: 1 },
  annoyance: { angry: 0.5 },
  disgust: { angry: 0.6, sad: 0.2 },
  disapproval: { angry: 0.4 },
  sadness: { sad: 1 },
  sad: { sad: 1 },
  grief: { sad: 1 },
  remorse: { sad: 0.7 },
  disappointment: { sad: 0.6 },
  embarrassment: { sad: 0.3, happy: 0.2 },
  fear: { sad: 0.5, surprised: 0.5 },
  nervousness: { sad: 0.35, surprised: 0.25 },
  surprise: { surprised: 1 },
  surprised: { surprised: 1 },
  realization: { surprised: 0.6 },
  confusion: { surprised: 0.4, sad: 0.15 },
  curiosity: { surprised: 0.3, happy: 0.2 },
  // Spanish names a model may write.
  feliz: { happy: 1 },
  alegria: { happy: 1 },
  enojo: { angry: 1 },
  enojado: { angry: 1 },
  enojada: { angry: 1 },
  triste: { sad: 1 },
  tristeza: { sad: 1 },
  sorpresa: { surprised: 1 },
  sorprendido: { surprised: 1 },
  sorprendida: { surprised: 1 },
  relajado: { relaxed: 1 },
  relajada: { relaxed: 1 },
  miedo: { sad: 0.5, surprised: 0.5 },
};

const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[áàä]/g, "a")
    .replace(/[éèë]/g, "e")
    .replace(/[íìï]/g, "i")
    .replace(/[óòö]/g, "o")
    .replace(/[úùü]/g, "u")
    .replace(/ñ/g, "n")
    .trim();

/** Weights for every VRM preset (missing ones = 0). Unknown names → neutral. */
export function vrmWeightsFor(expression: string | undefined | null): Record<VrmPreset, number> {
  const w = MAP[fold(expression ?? "")] ?? {};
  return { happy: w.happy ?? 0, angry: w.angry ?? 0, sad: w.sad ?? 0, relaxed: w.relaxed ?? 0, surprised: w.surprised ?? 0 };
}

export type Viseme = "aa" | "ih" | "ou" | "ee" | "oh" | "";
/** [start ms, viseme ("" = mouth closed), weight]. */
export type VisemeStep = [number, Viseme, number];

const VOWEL: Record<string, Viseme> = { a: "aa", e: "ee", i: "ih", y: "ih", o: "oh", u: "ou" };

/**
 * Approximate visemes for `text` read at `charsPerSecond`: vowels open the mouth with their
 * shape, consonants nearly close it, pauses after punctuation close it longer. Consecutive
 * identical steps are merged. Capped at `maxChars`.
 */
export function visemeTimeline(text: string, charsPerSecond = 14, maxChars = 4000): VisemeStep[] {
  const per = 1000 / Math.max(4, charsPerSecond);
  const out: VisemeStep[] = [];
  let t = 0;
  const push = (v: Viseme, w: number, ms: number) => {
    const last = out[out.length - 1];
    if (last && last[1] === v && last[2] === w) {
      t += ms;
      return;
    }
    out.push([Math.round(t), v, w]);
    t += ms;
  };
  for (const ch of fold(text.slice(0, maxChars))) {
    if (VOWEL[ch]) push(VOWEL[ch], ch === "a" || ch === "o" ? 0.85 : 0.7, per);
    else if (/[a-z0-9]/.test(ch)) push("", 0, per * 0.8);
    else if (/[.!?;:…]/.test(ch)) push("", 0, per * 4);
    else if (ch === ",") push("", 0, per * 2);
    else push("", 0, per * 0.6);
  }
  out.push([Math.round(t), "", 0]);
  return out;
}

/** The step active at `ms` (null before the start / after the end). */
export function visemeAt(timeline: VisemeStep[], ms: number): VisemeStep | null {
  if (timeline.length === 0 || ms < timeline[0][0] || ms > timeline[timeline.length - 1][0]) return null;
  let cur: VisemeStep | null = null;
  for (const step of timeline) {
    if (step[0] > ms) break;
    cur = step;
  }
  return cur;
}

/** Speaking speed of the phone's TTS at a given rate (1 = normal), in characters per second. */
export const ttsCharsPerSecond = (rate = 1) => 14 * Math.max(0.3, Math.min(3, rate || 1));
