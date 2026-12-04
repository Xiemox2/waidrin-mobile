// SPDX-License-Identifier: AGPL-3.0-or-later
// Image generation for the current game: files in documentDirectory/images/<saveId>/,
// entries in the game's extras (so they are saved and exported with it). One request
// at a time; automatic images for new places / characters run in the background.

import { getState } from "@waidrin/engine";
import { fetch as expoFetch } from "expo/fetch";
import * as FileSystem from "expo-file-system/legacy";
import { getExtras, updateExtras, useRuntime } from "../game/store";
import { makeId } from "../game/text";
import type { GameImage } from "../game/types";
import { getSecret } from "../settings/secrets";
import { getSettings } from "../settings/store";
import { characterPrompt, generateImage, scenePrompt } from "./backends";
import type { ImageFetch } from "./types";
import { create } from "zustand";

export const imagesDir = (saveId: string) => `${FileSystem.documentDirectory}images/${saveId}/`;
export const imageUri = (saveId: string, file: string) => `${imagesDir(saveId)}${file}`;

/** Progress of the image queue (for the UI). */
export const useImageQueue = create<{ running: string; step: number; total: number; pending: number; lastError: string }>(() => ({
  running: "",
  step: 0,
  total: 0,
  pending: 0,
  lastError: "",
}));

type Job = { kind: GameImage["kind"]; subject: string; prompt: string; saveId: string };
const queue: Job[] = [];
let working = false;

export function enqueueImage(job: Omit<Job, "saveId">): void {
  const saveId = useRuntime.getState().currentSaveId;
  if (!saveId) return;
  if (queue.some((j) => j.saveId === saveId && j.kind === job.kind && j.subject === job.subject)) return;
  queue.push({ ...job, saveId });
  useImageQueue.setState({ pending: queue.length });
  if (!working) void work();
}

async function work() {
  working = true;
  try {
    while (queue.length > 0) {
      const job = queue.shift() as Job;
      useImageQueue.setState({ running: job.subject, step: 0, total: 0, pending: queue.length });
      try {
        const s = getSettings().images;
        const img = await generateImage(s, job.prompt, {
          fetch: expoFetch as unknown as ImageFetch,
          apiKey: s.useApiKey ? getSecret("api") : "",
          onProgress: (step, total) => useImageQueue.setState({ step, total }),
        });
        const dir = imagesDir(job.saveId);
        const info = await FileSystem.getInfoAsync(dir);
        if (!info.exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
        const id = makeId("i");
        const file = `${id}.${img.ext}`;
        await FileSystem.writeAsStringAsync(`${dir}${file}`, img.base64, { encoding: FileSystem.EncodingType.Base64 });
        const entry: GameImage = {
          id,
          file,
          kind: job.kind,
          subject: job.subject,
          prompt: job.prompt,
          backend: s.backend,
          width: img.width,
          height: img.height,
          createdAt: Date.now(),
        };
        // The user may have switched games meanwhile: only attach to the game it belongs to.
        if (useRuntime.getState().currentSaveId === job.saveId) {
          updateExtras((e) => ({ ...e, images: [...(e.images ?? []), entry] }));
        } else {
          await FileSystem.deleteAsync(`${dir}${file}`, { idempotent: true });
        }
        useImageQueue.setState({ lastError: "" });
      } catch (e) {
        useImageQueue.setState({ lastError: e instanceof Error ? e.message : String(e) });
      }
    }
  } finally {
    working = false;
    useImageQueue.setState({ running: "", pending: 0 });
  }
}

export function imageFor(kind: GameImage["kind"], subject: string): GameImage | undefined {
  return [...(getExtras().images ?? [])].reverse().find((i) => i.kind === kind && i.subject === subject);
}

/** After a turn: queue images for places / characters that don't have one yet. */
export function queueAutoImages(): void {
  const s = getSettings().images;
  if (!s.enabled) return;
  const state = getState();
  if (state.view !== "chat") return;
  const have = new Set((getExtras().images ?? []).map((i) => `${i.kind}:${i.subject}`));
  if (s.autoScenes) {
    for (const l of state.locations) if (!have.has(`scene:${l.name}`)) enqueueImage({ kind: "scene", subject: l.name, prompt: scenePrompt(l, state.world.name) });
  }
  if (s.autoCharacters) {
    for (const c of [state.protagonist, ...state.characters]) {
      if (!have.has(`character:${c.name}`)) enqueueImage({ kind: "character", subject: c.name, prompt: characterPrompt(c) });
    }
  }
}

export function generateForScene(locationIndex: number): void {
  const state = getState();
  const l = state.locations[locationIndex];
  if (l) enqueueImage({ kind: "scene", subject: l.name, prompt: scenePrompt(l, state.world.name) });
}

export function generateForCharacter(name: string): void {
  const state = getState();
  const c = [state.protagonist, ...state.characters].find((x) => x.name === name);
  if (c) enqueueImage({ kind: "character", subject: c.name, prompt: characterPrompt(c) });
}

export async function deleteImage(id: string): Promise<void> {
  const saveId = useRuntime.getState().currentSaveId;
  const img = (getExtras().images ?? []).find((i) => i.id === id);
  if (!img) return;
  updateExtras((e) => ({ ...e, images: (e.images ?? []).filter((i) => i.id !== id) }));
  if (saveId) await FileSystem.deleteAsync(imageUri(saveId, img.file), { idempotent: true });
}

/** Quick connection test: one small image. */
export async function testImageBackend(): Promise<string> {
  const s = getSettings().images;
  const img = await generateImage({ ...s, steps: Math.min(s.steps, 8) }, "a small red apple on a wooden table", {
    fetch: expoFetch as unknown as ImageFetch,
    apiKey: s.useApiKey ? getSecret("api") : "",
  });
  const uri = `${FileSystem.cacheDirectory}image-test.${img.ext}`;
  await FileSystem.writeAsStringAsync(uri, img.base64, { encoding: FileSystem.EncodingType.Base64 });
  return uri;
}
