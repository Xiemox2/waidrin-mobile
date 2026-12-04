// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.7.0 updatable engine — pure logic (no React Native imports, unit-tested in tests/v070.test.ts).
// The native side (patches/llama.rn+0.12.9.patch → WaidrinEngine.java) reads the same state files
// from <documentDirectory>/engines/: active, good, broken, loading, rollback, loaded (.txt).

export const ENGINE_RELEASE_PREFIX = "engine-";
export const RELEASES_URL = "https://api.github.com/repos/Xiemox2/waidrin-mobile/releases?per_page=30";
/** Same order WaidrinEngine.java / llama.rn try them (best first). */
export const VARIANT_ORDER = ["v8_2_dotprod_i8mm_hexagon_opencl", "v8_2_dotprod_i8mm", "v8_2_dotprod", "v8_2_i8mm", "v8_2", "v8"] as const;

export interface EngineFile {
  name: string;
  sha256: string;
  size: number;
}

export interface EngineManifest {
  format: "waidrin-engine";
  formatVersion: number;
  build: string;
  llamaCppCommit: string;
  llamaRn: string;
  reactNative: string;
  appVersion?: string;
  createdAt?: string;
  variants: Record<string, { files: EngineFile[] }>;
  smokeModel: EngineFile | null;
}

export interface EngineRelease {
  tag: string;
  build: string;
  url: string;
  publishedAt: string;
  assets: Record<string, string>; // file name → download URL
}

export interface EngineState {
  active: string; // "" = bundled
  good: string;
  broken: string[];
  loading: string;
  rollback: { build: string; reason: string } | null;
  loaded: { build: string; variant: string } | null;
}

const NAME_RE = /^[A-Za-z0-9._-]{1,80}$/;
const HEX64 = /^[0-9a-f]{64}$/;

function isFile(f: unknown): f is EngineFile {
  const x = f as EngineFile;
  return !!x && typeof x.name === "string" && NAME_RE.test(x.name) && typeof x.sha256 === "string" && HEX64.test(x.sha256) && typeof x.size === "number" && x.size > 0;
}

/** Validates a parsed manifest (after the signature check). Throws a short reason. */
export function parseManifest(raw: unknown): EngineManifest {
  const m = raw as EngineManifest;
  if (!m || m.format !== "waidrin-engine") throw new Error("not a waidrin engine manifest");
  if (m.formatVersion !== 1) throw new Error(`unsupported manifest version ${m.formatVersion}`);
  if (typeof m.build !== "string" || !NAME_RE.test(m.build)) throw new Error("bad build name");
  if (!m.variants || typeof m.variants !== "object") throw new Error("no variants");
  for (const [name, v] of Object.entries(m.variants)) {
    if (!NAME_RE.test(name) || !v || !Array.isArray(v.files) || !v.files.every(isFile)) throw new Error(`bad variant ${name}`);
    const names = v.files.map((f) => f.name);
    if (!names.includes(`librnllama_${name}.so`) || !names.includes(`librnllama_jni_${name}.so`)) throw new Error(`variant ${name} is incomplete`);
  }
  if (m.smokeModel != null && !isFile(m.smokeModel)) throw new Error("bad smoke model");
  return m;
}

/** Wrappers are rebuilt with a given llama.rn + React Native: both must match the app exactly (major.minor for RN). */
export function compatibility(m: EngineManifest, app: { llamaRn: string; reactNative: string }): { ok: true } | { ok: false; reason: string } {
  if (m.llamaRn !== app.llamaRn) return { ok: false, reason: `llama.rn ${m.llamaRn} ≠ ${app.llamaRn}` };
  const mm = (v: string) => v.split(".").slice(0, 2).join(".");
  if (mm(m.reactNative) !== mm(app.reactNative)) return { ok: false, reason: `React Native ${m.reactNative} ≠ ${app.reactNative}` };
  return { ok: true };
}

/**
 * Which variant to download: the one the bundled engine picked on this phone (from loaded.txt,
 * e.g. "rnllama_jni_v8_2_dotprod_i8mm"), or the next best available one, or the safest (v8).
 */
export function chooseVariant(m: EngineManifest, bundledLoaded: string | undefined): string | null {
  const available = VARIANT_ORDER.filter((v) => m.variants[v]);
  if (available.length === 0) return null;
  const current = (bundledLoaded ?? "").replace(/^rnllama_jni_/, "");
  const start = VARIANT_ORDER.indexOf(current as (typeof VARIANT_ORDER)[number]);
  if (start < 0) return available.includes("v8") ? "v8" : available[available.length - 1];
  return VARIANT_ORDER.slice(start).find((v) => m.variants[v]) ?? null;
}

/** engine-* releases from the GitHub API list, newest first. */
export function engineReleases(list: unknown): EngineRelease[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((r) => r && !r.draft && typeof r.tag_name === "string" && r.tag_name.startsWith(ENGINE_RELEASE_PREFIX))
    .map((r) => {
      const assets: Record<string, string> = {};
      for (const a of Array.isArray(r.assets) ? r.assets : []) if (a?.name && a?.browser_download_url) assets[a.name] = a.browser_download_url;
      return { tag: r.tag_name as string, build: (r.tag_name as string).slice(ENGINE_RELEASE_PREFIX.length), url: String(r.html_url ?? ""), publishedAt: String(r.published_at ?? ""), assets };
    })
    .filter((r) => NAME_RE.test(r.build) && r.assets["manifest.json"] && r.assets["manifest.sig"])
    .sort((a, b) => buildNumber(b.build) - buildNumber(a.build) || b.publishedAt.localeCompare(a.publishedAt));
}

export function buildNumber(build: string): number {
  const m = /^b(\d+)/.exec(build);
  return m ? Number(m[1]) : 0;
}

/** Parses the text contents of the state files (missing file = ""). */
export function parseState(files: { active: string; good: string; broken: string; loading: string; rollback: string; loaded: string }): EngineState {
  const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);
  const rb = lines(files.rollback);
  const ld = lines(files.loaded);
  return {
    active: files.active.trim(),
    good: files.good.trim(),
    broken: lines(files.broken),
    loading: files.loading.trim(),
    rollback: rb.length ? { build: rb[0], reason: rb.slice(1).join(" ") || "crash" } : null,
    loaded: ld.length ? { build: ld[0], variant: ld[1] ?? "" } : null,
  };
}

/** The selected build needs its smoke test: chosen, not verified yet, not known broken. */
export function needsSmokeTest(s: EngineState): boolean {
  return !!s.active && s.active !== s.good && !s.broken.includes(s.active);
}

export type StateWrite = { file: "active" | "good" | "broken" | "loading" | "rollback"; text: string | null }; // null = delete

/** File changes after the smoke test of `build` (mirror of WaidrinEngine.markBroken on failure). */
export function afterSmokeTest(s: EngineState, build: string, ok: boolean, reason = "smoke-test"): StateWrite[] {
  if (ok) return [{ file: "good", text: build }, { file: "loading", text: null }];
  const broken = s.broken.includes(build) ? s.broken : [...s.broken, build];
  const fallback = s.good && s.good !== build && !broken.includes(s.good) ? s.good : null;
  return [
    { file: "broken", text: broken.join("\n") },
    { file: "rollback", text: `${build}\n${reason}` },
    { file: "loading", text: null },
    ...(s.active === build ? [{ file: "active" as const, text: fallback }] : []),
  ];
}

/** Choosing a build by hand (or the bundled one, build = ""). A broken build can be retried explicitly. */
export function activateWrites(s: EngineState, build: string): StateWrite[] {
  const writes: StateWrite[] = [{ file: "active", text: build || null }, { file: "loading", text: null }];
  if (build && s.broken.includes(build)) writes.push({ file: "broken", text: s.broken.filter((b) => b !== build).join("\n") });
  return writes;
}

/** Installed builds that can be deleted (everything except the selected and the last good one). */
export function prunable(installed: string[], s: EngineState): string[] {
  return installed.filter((b) => b !== s.active && b !== s.good);
}

/** True when the engine running now differs from the selection → a restart is pending. */
export function restartPending(s: EngineState, loadedThisSession: boolean): boolean {
  if (!loadedThisSession || !s.loaded) return false;
  const running = s.loaded.build === "bundled" ? "" : s.loaded.build;
  return running !== s.active;
}

export function hex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_LOOKUP = (() => {
  const t = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i;
  return t;
})();

/** Base64 → bytes (ignores whitespace / padding). */
export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buf = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < clean.length; i++) {
    buf = (buf << 6) | B64_LOOKUP[clean.charCodeAt(i)];
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buf >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

export function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}
