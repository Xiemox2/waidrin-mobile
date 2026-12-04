// SPDX-License-Identifier: AGPL-3.0-or-later
// Image generation for the current game: files in documentDirectory/images/<saveId>/,
// entries in the game's extras (so they are saved and exported with it). One request
// at a time; automatic images for new places / characters run in the background.
// v0.4.1: every batch runs inside runImageSession (orchestrator.ts): free the on-device text
// model, open Local Dream / Nightmare if needed, generate, come back, reload the text model.

import { getState } from "@waidrin/engine";
import Constants from "expo-constants";
import { fetch as expoFetch } from "expo/fetch";
import * as FileSystem from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import { Alert, Linking } from "react-native";
import { getDeviceBackend } from "../backends";
import { holdDevice, waitDeviceIdle } from "../backends/device/gate";
import { unloadEmbeddings } from "../rag/embedder";
import { getExtras, updateExtras, useRuntime } from "../game/store";
import { makeId } from "../game/text";
import type { GameImage } from "../game/types";
import { getSecret } from "../settings/secrets";
import i18n from "../i18n";
import { getSettings } from "../settings/store";
import { characterPrompt, generateImage, scenePrompt } from "./backends";
import { ImageAppError, type OrchestratorDeps, type OrchestratorStep, runImageSession } from "./orchestrator";
import type { ImageFetch, ImageSettings } from "./types";
import { create } from "zustand";

export const imagesDir = (saveId: string) => `${FileSystem.documentDirectory}images/${saveId}/`;
export const imageUri = (saveId: string, file: string) => `${imagesDir(saveId)}${file}`;

/** Progress of the image queue (for the UI). */
export const useImageQueue = create<{ running: string; step: number; total: number; pending: number; lastError: string; stage: OrchestratorStep | "" }>(() => ({
  running: "",
  step: 0,
  total: 0,
  pending: 0,
  lastError: "",
  stage: "",
}));

const OWN_PACKAGE = Constants.expoConfig?.android?.package ?? "com.xiemox2.waidrinmobile";

/** The real effects behind the orchestration (llama.rn, Android intents, HTTP). */
function orchestratorDeps(): OrchestratorDeps {
  return {
    fetch: expoFetch as unknown as ImageFetch,
    token: getSecret("nightmare"),
    textOnDevice: () => getSettings().activeBackend === "device",
    textLoaded: () => getDeviceBackend().isLoaded(),
    holdText: async () => {
      const unblock = holdDevice();
      await waitDeviceIdle();
      return unblock;
    },
    releaseText: async () => {
      await unloadEmbeddings(); // v0.5: the RAG embeddings model too
      await getDeviceBackend().unload();
    },
    reloadText: () => getDeviceBackend().ensureLoaded(),
    isInstalled: (pkg) =>
      IntentLauncher.getApplicationIconAsync(pkg).then(
        () => true,
        () => false,
      ),
    openApp: async (pkg) => IntentLauncher.openApplication(pkg),
    returnToApp: async () => IntentLauncher.openApplication(OWN_PACKAGE),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => Date.now(),
    onStep: (stage) => useImageQueue.setState({ stage: stage === "done" ? "" : stage }),
  };
}

/** Text for an orchestration error (translated by code) and, if not installed, a download offer. */
export function describeImageError(e: unknown): string {
  if (e instanceof ImageAppError) {
    return i18n.t(`images.err_${e.code}`, { app: e.app.name, detail: e.message, seconds: getSettings().images.waitTimeoutSec });
  }
  return e instanceof Error ? e.message : String(e);
}

let offeredDownload = false;
function offerDownload(e: unknown): void {
  if (!(e instanceof ImageAppError) || e.code !== "notInstalled" || offeredDownload) return;
  offeredDownload = true;
  Alert.alert(i18n.t("images.notInstalledTitle", { app: e.app.name }), i18n.t("images.notInstalledBody", { app: e.app.name, pkg: e.app.packageName }), [
    { text: i18n.t("common.cancel"), style: "cancel", onPress: () => (offeredDownload = false) },
    {
      text: i18n.t("images.download"),
      onPress: () => {
        offeredDownload = false;
        Linking.openURL(e.app.downloadUrl).catch(() => undefined);
      },
    },
  ]);
}

function reloadNote(error: string | undefined): string {
  return error ? i18n.t("images.err_reload", { detail: error }) : "";
}

function generateDeps(s: ImageSettings, onProgress?: (step: number, total: number) => void) {
  return {
    fetch: expoFetch as unknown as ImageFetch,
    apiKey: s.useApiKey ? getSecret("api") : "",
    token: getSecret("nightmare"),
    onProgress,
    progressPollMs: s.backend === "nightmare" ? 2000 : 0,
  };
}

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
      const s = getSettings().images;
      try {
        const result = await runImageSession(s, orchestratorDeps(), drain);
        useImageQueue.setState((q) => ({ lastError: reloadNote(result.reloadError) || q.lastError }));
      } catch (e) {
        // The image app could not be reached: drop this batch (it is retried after the next turn).
        queue.length = 0;
        const reload = reloadNote((e as { reloadError?: string }).reloadError);
        useImageQueue.setState({ lastError: [describeImageError(e), reload].filter(Boolean).join(" ") });
        offerDownload(e);
      }
    }
  } finally {
    working = false;
    useImageQueue.setState({ running: "", pending: 0, stage: "" });
  }
}

/** Generates every queued image (inside one orchestration session). */
async function drain(): Promise<void> {
  while (queue.length > 0) {
    const job = queue.shift() as Job;
    useImageQueue.setState({ running: job.subject, step: 0, total: 0, pending: queue.length });
    try {
      const s = getSettings().images;
      const img = await generateImage(s, job.prompt, generateDeps(s, (step, total) => useImageQueue.setState({ step, total })));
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

/** Quick connection test: one small image (with the same orchestration as the game). */
export async function testImageBackend(): Promise<string> {
  const s = getSettings().images;
  try {
    const { value: img, reloadError } = await runImageSession(s, orchestratorDeps(), () =>
      generateImage({ ...s, steps: Math.min(s.steps, 8) }, "a small red apple on a wooden table", generateDeps(s)),
    );
    if (reloadError) useImageQueue.setState({ lastError: reloadNote(reloadError) });
    const uri = `${FileSystem.cacheDirectory}image-test.${img.ext}`;
    await FileSystem.writeAsStringAsync(uri, img.base64, { encoding: FileSystem.EncodingType.Base64 });
    return uri;
  } catch (e) {
    offerDownload(e);
    throw new Error(describeImageError(e));
  }
}

/** Local Dream host mode: the installed models (GET /models on the control port). */
export async function listLocalDreamModels(): Promise<{ id: string; name: string }[]> {
  const s = getSettings().images;
  const r = await expoFetch(`${s.localDreamControlUrl.trim().replace(/\/+$/, "")}/models`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const data = (await r.json()) as { models?: { id?: string; name?: string }[] };
  return (data.models ?? []).filter((m) => m.id).map((m) => ({ id: String(m.id), name: String(m.name ?? m.id) }));
}

/** Nightmare Mobile: the installed image models (GET /sdapi/v1/sd-models, with the token). */
export async function listNightmareModels(): Promise<{ id: string; name: string }[]> {
  const s = getSettings().images;
  const token = getSecret("nightmare");
  const r = await expoFetch(`${s.nightmareUrl.trim().replace(/\/+$/, "")}/sdapi/v1/sd-models`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!r.ok) throw new Error(r.status === 401 ? i18n.t("images.err_token") : `HTTP ${r.status}`);
  const data = (await r.json()) as { title?: string; model_name?: string }[];
  return data.filter((m) => m.title).map((m) => ({ id: String(m.title), name: String(m.model_name ?? m.title) }));
}
