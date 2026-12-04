// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.4.1: automatic orchestration when an image app on this phone (Local Dream or
// Nightmare Mobile) has to generate while the text model runs on-device (llama.rn):
//
//   1. free the text model (wait for running text work, block new work, release it);
//   2. if the image server does not answer: open the app (Android launch intent) and poll
//      its server until it answers or the timeout ends. Local Dream with host mode and a
//      model id: ask it to load that model (POST /select on the control port, 8808);
//   3. generate (the caller's jobs);
//   4. try to bring Waidrin Mobile back to the front;
//   5. reload the text model now ("immediate") or on the next turn ("lazy").
//
// Neither app exposes an intent to start its server or load a model (see apps.ts), so the
// user may have to start it once by hand; the error says how. Pure: every effect is a dep.

import { type ImageApp, imageAppFor, imageRunsOnPhone } from "./apps";
import type { ImageFetch, ImageSettings } from "./types";

export type OrchestratorStep = "releasing" | "opening" | "waiting" | "loadingModel" | "generating" | "returning" | "reloading" | "done";

export interface OrchestratorDeps {
  fetch: ImageFetch;
  /** Nightmare API token (only for the authenticated calls; /info needs none). */
  token?: string;
  textOnDevice(): boolean;
  textLoaded(): boolean;
  /** Blocks new text work and resolves once running work is done. Returns "unblock". */
  holdText(): Promise<() => void>;
  releaseText(): Promise<void>;
  reloadText(): Promise<void>;
  isInstalled(packageName: string): Promise<boolean>;
  openApp(packageName: string): Promise<void>;
  returnToApp(): Promise<void>;
  sleep(ms: number): Promise<void>;
  now(): number;
  onStep?(step: OrchestratorStep, detail?: string): void;
}

export type OrchestratorErrorCode = "notInstalled" | "serverTimeout" | "notRunning" | "modelLoad" | "openFailed";

export class ImageAppError extends Error {
  constructor(
    readonly code: OrchestratorErrorCode,
    readonly app: ImageApp,
    message: string,
  ) {
    super(message);
    this.name = "ImageAppError";
  }
}

export interface SessionResult<T> {
  value: T;
  released: boolean;
  opened: boolean;
  reloaded: boolean;
  /** Set when the immediate reload failed (the text model then loads on the next turn). */
  reloadError?: string;
}

const trimUrl = (u: string) => u.trim().replace(/\/+$/, "");
export const POLL_MS = 1500;

async function getJson(deps: OrchestratorDeps, url: string, headers: Record<string, string> = {}): Promise<Record<string, unknown> | null> {
  try {
    const r = await deps.fetch(url, { method: "GET", headers });
    if (!r.ok) return null;
    const text = await r.text();
    try {
      return (JSON.parse(text) as Record<string, unknown>) ?? {};
    } catch {
      return {};
    }
  } catch {
    return null;
  }
}

/** Does the image server answer? Local Dream: GET /health; Nightmare: GET /info (app = "nightmare"). */
export async function serverAnswers(s: ImageSettings, deps: OrchestratorDeps): Promise<boolean> {
  if (s.backend === "localdream") return (await getJson(deps, `${trimUrl(s.localDreamUrl)}/health`)) !== null;
  if (s.backend === "nightmare") {
    const info = await getJson(deps, `${trimUrl(s.nightmareUrl)}/info`);
    return info !== null && info.app === "nightmare";
  }
  return true;
}

/** Local Dream host mode: is the wanted model the one being served? */
async function localDreamServing(s: ImageSettings, deps: OrchestratorDeps): Promise<{ reachable: boolean; ready: boolean; error?: string }> {
  const st = await getJson(deps, `${trimUrl(s.localDreamControlUrl)}/status`);
  if (!st) return { reachable: false, ready: false };
  const want = s.localDreamModelId.trim();
  if (st.state === "error" && (!st.error_model_id || st.error_model_id === want)) return { reachable: true, ready: false, error: String(st.message ?? "error") };
  return { reachable: true, ready: st.state === "running" && st.serving_model_id === want };
}

async function waitUntil(deps: OrchestratorDeps, deadline: number, check: () => Promise<boolean>): Promise<boolean> {
  for (;;) {
    if (await check()) return true;
    if (deps.now() >= deadline) return false;
    await deps.sleep(POLL_MS);
  }
}

/**
 * Makes sure the image app's server answers (opening the app if allowed). Returns whether
 * the app was opened. Throws ImageAppError with a code the UI explains.
 */
export async function prepareImageApp(s: ImageSettings, deps: OrchestratorDeps): Promise<{ opened: boolean }> {
  const app = imageAppFor(s.backend);
  if (!app || !imageRunsOnPhone(s)) return { opened: false };
  const wantModel = s.backend === "localdream" && s.localDreamModelId.trim() !== "";
  const ready = async () => {
    if (wantModel) {
      const st = await localDreamServing(s, deps);
      if (st.reachable) return st.ready && (await serverAnswers(s, deps));
    }
    return serverAnswers(s, deps);
  };
  if (await ready()) return { opened: false };

  let opened = false;
  // Local Dream host mode already answering: no need to open the app, just ask for the model.
  const controlUp = wantModel && (await localDreamServing(s, deps)).reachable;
  if (controlUp) {
    // nothing to open
  } else if (s.autoOpenApp) {
    if (!(await deps.isInstalled(app.packageName))) {
      throw new ImageAppError("notInstalled", app, `${app.name} is not installed (${app.packageName}).`);
    }
    deps.onStep?.("opening", app.name);
    try {
      await deps.openApp(app.packageName);
    } catch (e) {
      throw new ImageAppError("openFailed", app, `${app.name} could not be opened: ${e instanceof Error ? e.message : String(e)}`);
    }
    opened = true;
  } else if (!(await serverAnswers(s, deps)) && !wantModel) {
    throw new ImageAppError("notRunning", app, `${app.name} is not answering at ${s.backend === "nightmare" ? s.nightmareUrl : s.localDreamUrl}.`);
  }

  const deadline = deps.now() + Math.max(5, s.waitTimeoutSec) * 1000;
  deps.onStep?.("waiting", app.name);

  if (wantModel) {
    // Host mode on: wait for the control port, ask for the model, wait until it runs.
    const control = await waitUntil(deps, deadline, async () => (await localDreamServing(s, deps)).reachable);
    if (control) {
      const st = await localDreamServing(s, deps);
      if (!st.ready) {
        deps.onStep?.("loadingModel", s.localDreamModelId);
        try {
          const r = await deps.fetch(`${trimUrl(s.localDreamControlUrl)}/select`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ model_id: s.localDreamModelId.trim(), width: s.width, height: s.height }),
          });
          if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text().catch(() => "")).slice(0, 200)}`);
        } catch (e) {
          throw new ImageAppError("modelLoad", app, `Local Dream could not load "${s.localDreamModelId}": ${e instanceof Error ? e.message : String(e)}`);
        }
        let failure = "";
        const running = await waitUntil(deps, deadline, async () => {
          const now = await localDreamServing(s, deps);
          if (now.error) failure = now.error;
          return now.ready || !!now.error;
        });
        if (failure) throw new ImageAppError("modelLoad", app, `Local Dream could not load "${s.localDreamModelId}": ${failure}`);
        if (!running) throw new ImageAppError("serverTimeout", app, `Local Dream did not load "${s.localDreamModelId}" within ${s.waitTimeoutSec} s.`);
      }
    }
  }

  const up = await waitUntil(deps, deadline, () => serverAnswers(s, deps));
  if (!up) throw new ImageAppError("serverTimeout", app, `${app.name} did not answer within ${s.waitTimeoutSec} s.`);
  return { opened };
}

/** Should the text model be freed for this image backend? */
export function shouldReleaseText(s: ImageSettings, deps: Pick<OrchestratorDeps, "textOnDevice">): boolean {
  return s.releaseTextModel && deps.textOnDevice() && imageRunsOnPhone(s);
}

/**
 * Runs `jobs` (one or more image generations) inside the orchestration described above.
 * The text model is blocked for the whole session, so it is not reloaded in between.
 */
export async function runImageSession<T>(s: ImageSettings, deps: OrchestratorDeps, jobs: () => Promise<T>): Promise<SessionResult<T>> {
  const release = shouldReleaseText(s, deps);
  let unblock: (() => void) | null = null;
  let released = false;
  let reloaded = false;
  let reloadError: string | undefined;
  let opened = false;
  let value: T | undefined;
  let failure: unknown = null;
  try {
    if (release) {
      unblock = await deps.holdText();
      if (deps.textLoaded()) {
        deps.onStep?.("releasing");
        await deps.releaseText();
        released = true;
      }
    }
    opened = (await prepareImageApp(s, deps)).opened;
    deps.onStep?.("generating");
    value = await jobs();
    if (opened && s.returnToApp) {
      deps.onStep?.("returning");
      await deps.returnToApp().catch(() => undefined);
    }
  } catch (e) {
    failure = e;
  }
  unblock?.();
  if (released && s.reloadMode === "immediate") {
    deps.onStep?.("reloading");
    try {
      await deps.reloadText();
      reloaded = true;
    } catch (e) {
      reloadError = e instanceof Error ? e.message : String(e);
    }
  }
  deps.onStep?.("done");
  if (failure) {
    if (reloadError && failure instanceof Error) (failure as Error & { reloadError?: string }).reloadError = reloadError;
    throw failure;
  }
  return { value: value as T, released, opened, reloaded, reloadError };
}
