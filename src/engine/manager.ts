// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.7.0 updatable engine — device side: catalog, download + verification, activation,
// smoke test and rollback notice. Native loading/rollback: patches/llama.rn+0.12.9.patch.
import * as FileSystem from "expo-file-system/legacy";
import { restartApp } from "../../modules/waidrin-restart";
import {
  activateWrites,
  afterSmokeTest,
  chooseVariant,
  compatibility,
  type EngineManifest,
  type EngineRelease,
  type EngineState,
  engineReleases,
  needsSmokeTest,
  parseManifest,
  parseState,
  RELEASES_URL,
  type StateWrite,
} from "./state";
import { engineLoadedThisSession, markEngineLoaded, smokeTestDone } from "./session";
import { createSha256, verifyManifestSignature } from "./verify";

export { engineLoadedThisSession };

export const ENGINE_ROOT = `${FileSystem.documentDirectory}engines/`;
const SMOKE_DIR = `${ENGINE_ROOT}smoke/`;
const STATE_FILES = ["active", "good", "broken", "loading", "rollback", "loaded"] as const;
const HASH_CHUNK = 1 << 20;

// Bundled versions (the wrappers of a downloaded engine must have been built against these).
const APP_COMPAT = {
  llamaRn: (require("llama.rn/package.json") as { version: string }).version,
  reactNative: (require("react-native/package.json") as { version: string }).version,
};


async function readText(uri: string): Promise<string> {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists ? await FileSystem.readAsStringAsync(uri) : "";
  } catch {
    return "";
  }
}

export async function readEngineState(): Promise<EngineState> {
  const texts = await Promise.all(STATE_FILES.map((f) => readText(`${ENGINE_ROOT}${f}.txt`)));
  return parseState(Object.fromEntries(STATE_FILES.map((f, i) => [f, texts[i]])) as Record<(typeof STATE_FILES)[number], string>);
}

async function applyWrites(writes: StateWrite[]) {
  await FileSystem.makeDirectoryAsync(ENGINE_ROOT, { intermediates: true }).catch(() => undefined);
  for (const w of writes) {
    const uri = `${ENGINE_ROOT}${w.file}.txt`;
    if (w.text == null || w.text === "") await FileSystem.deleteAsync(uri, { idempotent: true });
    else await FileSystem.writeAsStringAsync(uri, w.text);
  }
}

export async function installedBuilds(): Promise<string[]> {
  try {
    const names = await FileSystem.readDirectoryAsync(ENGINE_ROOT);
    const out: string[] = [];
    for (const n of names) {
      if (n === "smoke" || n.startsWith(".")) continue;
      if ((await FileSystem.getInfoAsync(`${ENGINE_ROOT}${n}/manifest.json`)).exists) out.push(n);
    }
    return out;
  } catch {
    return [];
  }
}

export async function fetchEngineCatalog(): Promise<EngineRelease[]> {
  const res = await fetch(RELEASES_URL);
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
  return engineReleases(await res.json());
}

async function sha256File(uri: string, size: number): Promise<string> {
  const h = createSha256();
  for (let pos = 0; pos < size; pos += HASH_CHUNK) {
    h.updateBase64(await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64, position: pos, length: Math.min(HASH_CHUNK, size - pos) }));
  }
  return h.hex();
}

async function download(url: string, uri: string, expected: { sha256: string; size: number }, onBytes: (n: number) => void) {
  const dl = FileSystem.createDownloadResumable(url, uri, {}, (p) => onBytes(p.totalBytesWritten));
  const res = await dl.downloadAsync();
  if (!res || res.status !== 200) throw new Error(`HTTP ${res?.status ?? "?"} ${url.split("/").pop()}`);
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists || info.size !== expected.size) throw new Error(`size mismatch: ${uri.split("/").pop()}`);
  if ((await sha256File(uri, expected.size)) !== expected.sha256) throw new Error(`sha256 mismatch: ${uri.split("/").pop()}`);
}

export type InstallProgress = { step: "manifest" | "download" | "verify" | "done"; file?: string; done: number; total: number };

/** Downloads + verifies one engine release into engines/<build>/ (does not activate it). */
export async function installEngine(release: EngineRelease, onProgress: (p: InstallProgress) => void): Promise<EngineManifest> {
  onProgress({ step: "manifest", done: 0, total: 0 });
  const [manifestText, sig] = await Promise.all([fetch(release.assets["manifest.json"]).then((r) => r.text()), fetch(release.assets["manifest.sig"]).then((r) => r.text())]);
  if (!verifyManifestSignature(manifestText, sig)) throw new Error("invalid signature");
  const manifest = parseManifest(JSON.parse(manifestText));
  if (manifest.build !== release.build) throw new Error("manifest build does not match the release");
  const compat = compatibility(manifest, APP_COMPAT);
  if (!compat.ok) throw new Error(compat.reason);
  await smokeTestDone();
  try {
    // Loads llama.rn's native code once so loaded.txt tells which CPU variant this phone uses.
    // biome-ignore lint/suspicious/noExplicitAny: native module
    await (require("llama.rn") as any).installJsi?.();
    markEngineLoaded();
  } catch {
    // no native module (e.g. web): fall back to the safest variant
  }
  const state = await readEngineState();
  const variant = chooseVariant(manifest, state.loaded?.variant);
  if (!variant) throw new Error("no variant for this phone");
  const files = [...manifest.variants[variant].files];
  const smoke = manifest.smokeModel;
  const total = files.reduce((n, f) => n + f.size, 0) + (smoke?.size ?? 0);
  let done = 0;
  const tmp = `${ENGINE_ROOT}.tmp-${manifest.build}/`;
  await FileSystem.deleteAsync(tmp, { idempotent: true });
  await FileSystem.makeDirectoryAsync(tmp, { intermediates: true });
  for (const f of files) {
    const url = release.assets[f.name];
    if (!url) throw new Error(`missing asset ${f.name}`);
    const base = done;
    await download(url, `${tmp}${f.name}`, f, (n) => onProgress({ step: "download", file: f.name, done: base + n, total }));
    done += f.size;
  }
  if (smoke) {
    const smokeUri = `${SMOKE_DIR}${smoke.name}`;
    const have = await FileSystem.getInfoAsync(smokeUri);
    if (!have.exists || have.size !== smoke.size || (await sha256File(smokeUri, smoke.size)) !== smoke.sha256) {
      await FileSystem.makeDirectoryAsync(SMOKE_DIR, { intermediates: true }).catch(() => undefined);
      const url = release.assets[smoke.name];
      if (!url) throw new Error(`missing asset ${smoke.name}`);
      const base = done;
      await download(url, smokeUri, smoke, (n) => onProgress({ step: "download", file: smoke.name, done: base + n, total }));
    }
  }
  await FileSystem.writeAsStringAsync(`${tmp}manifest.json`, manifestText);
  await FileSystem.writeAsStringAsync(`${tmp}variant.txt`, variant);
  const dest = `${ENGINE_ROOT}${manifest.build}/`;
  await FileSystem.deleteAsync(dest, { idempotent: true });
  await FileSystem.moveAsync({ from: tmp, to: dest });
  onProgress({ step: "done", done: total, total });
  return manifest;
}

/** Selects a build ("" = bundled). Takes effect after restarting the app. */
export async function activateEngine(build: string) {
  await applyWrites(activateWrites(await readEngineState(), build));
}

export async function deleteEngine(build: string) {
  const s = await readEngineState();
  if (build === s.active || build === s.good) throw new Error("in use");
  await FileSystem.deleteAsync(`${ENGINE_ROOT}${build}/`, { idempotent: true });
}

export async function clearRollbackNotice() {
  await applyWrites([{ file: "rollback", text: null }]);
}

/** Restarts the app; false when this build has no restart module (reopen manually). */
export function restartForEngine(): boolean {
  try {
    return restartApp();
  } catch {
    return false;
  }
}

export type SmokeResult = { ran: false } | { ran: true; build: string; ok: boolean; reason?: string; rolledBack: boolean };

/**
 * At startup: if a new build is selected and not verified, load it (llama.rn → WaidrinEngine.java
 * writes loading.txt) and run a tiny model. If this crashes, the next start rolls back natively.
 */
export async function runSmokeTestIfNeeded(): Promise<SmokeResult> {
  const before = await readEngineState();
  if (!needsSmokeTest(before)) return { ran: false };
  const build = before.active;
  const dir = `${ENGINE_ROOT}${build}/`;
  const manifestText = await readText(`${dir}manifest.json`);
  let reason = "";
  let ok = false;
  try {
    const manifest = parseManifest(JSON.parse(manifestText || "null"));
    if (!manifest.smokeModel) throw new Error("no smoke model");
    const model = `${SMOKE_DIR}${manifest.smokeModel.name}`;
    if (!(await FileSystem.getInfoAsync(model)).exists) throw new Error("smoke model missing");
    // biome-ignore lint/suspicious/noExplicitAny: native module
    const llama: any = require("llama.rn");
    const ctx = await llama.initLlama({ model: model.replace(/^file:\/\//, ""), n_ctx: 256, n_gpu_layers: 0, use_mlock: false, use_mmap: true });
    markEngineLoaded();
    const after = await readEngineState();
    if (after.loaded?.build !== build) {
      // The native side refused it (crash last time, missing files or load error) and rolled back.
      await ctx.release?.();
      return { ran: true, build, ok: false, reason: after.rollback?.reason ?? "not loaded", rolledBack: true };
    }
    const out = await ctx.completion({ prompt: "Once upon a time", n_predict: 8, temperature: 0 });
    await ctx.release?.();
    if (!out || typeof out.text !== "string") throw new Error("no output");
    ok = true;
  } catch (e) {
    reason = e instanceof Error ? e.message : String(e);
  }
  const state = await readEngineState();
  await applyWrites(afterSmokeTest(state, build, ok, reason.slice(0, 120)));
  return { ran: true, build, ok, reason: ok ? undefined : reason, rolledBack: !ok };
}
