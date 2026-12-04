// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit tests for v0.7.0: palettes + migration, the updatable engine (manifest, signature,
// state / rollback logic) and the Layla-style navigation map.
// Run with: npm run test:unit

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  activateWrites,
  afterSmokeTest,
  chooseVariant,
  compatibility,
  engineReleases,
  fromBase64,
  needsSmokeTest,
  parseManifest,
  parseState,
  prunable,
  restartPending,
} from "../src/engine/state";
import { createSha256, verifyManifestSignature } from "../src/engine/verify";
import en from "../src/i18n/en";
import es from "../src/i18n/es";
import { MORE_GROUPS, PANELS, type PanelId, reachablePanels, SETTINGS_CATEGORIES, TABS } from "../src/navigation";
import {
  CUSTOM_KEYS,
  customFromPreset,
  DEFAULT_APPEARANCE,
  exportPalette,
  importPalette,
  isLightTheme,
  luminance,
  migrateAppearance,
  normalizeCustom,
  PALETTES,
  paletteFor,
  readableOn,
} from "../src/theme";

// --- palette -------------------------------------------------------------------------------

test("palette: new default is purple on OLED black", () => {
  assert.equal(DEFAULT_APPEARANCE.theme, "oledPurple");
  const p = paletteFor(DEFAULT_APPEARANCE);
  assert.equal(p.bg, "#000000");
  assert.equal(p.gold.toLowerCase(), "#8b5cf6");
  assert.equal(p.cyan.toLowerCase(), "#a78bfa");
  assert.ok(luminance(p.panel) < 0.02 && luminance(p.panelAlt) < 0.03, "cards are very dark grays");
  assert.equal(p.onAccent, "#ffffff");
});

test("palette: presets keep the old gold/dark theme, light and midnight", () => {
  assert.deepEqual(Object.keys(PALETTES).sort(), ["dark", "light", "midnight", "oledPurple"]);
  assert.equal(PALETTES.dark.gold, "#d9b25f");
  assert.equal(paletteFor({ theme: "dark", accent: "#123abc" }).gold, "#123abc");
  assert.equal(paletteFor({ theme: "dark", accent: "#ffffff" }).onAccent, "#111111");
  assert.ok(isLightTheme({ theme: "light" }));
});

test("palette: custom colors, derived tones and light detection", () => {
  const custom = { ...customFromPreset("midnight"), primary: "#ff0088", background: "#fafafa", text: "#111111" };
  const p = paletteFor({ theme: "custom", accent: "#00ff00", custom });
  assert.equal(p.gold, "#ff0088", "custom theme ignores the preset accent");
  assert.equal(p.bg, "#fafafa");
  assert.equal(p.userBubble, custom.userBubble);
  assert.ok(isLightTheme({ theme: "custom", custom }));
  assert.equal(readableOn("#000000"), "#ffffff");
  // bad values fall back to the default
  assert.equal(normalizeCustom({ primary: "red" }).primary, DEFAULT_APPEARANCE.custom.primary);
});

test("palette: JSON export / import round trip and bare objects", () => {
  const c = { ...DEFAULT_APPEARANCE.custom, primary: "#123456", aiBubble: "#0A0B0C" };
  const back = importPalette(exportPalette(c, "mine"));
  assert.equal(back.primary, "#123456");
  assert.equal(back.aiBubble, "#0a0b0c");
  assert.equal(JSON.parse(exportPalette(c)).format, "waidrin-palette");
  assert.equal(importPalette('{"primary":"#abcdef"}').primary, "#abcdef");
  assert.throws(() => importPalette('{"primary":"blue"}'));
  assert.throws(() => importPalette("not json"));
  assert.equal(CUSTOM_KEYS.length, 7);
});

test("migration: users who never picked a theme move to purple OLED; choices stay", () => {
  // old v0.6 default (dark, no accent, no flag) → new default
  assert.equal(migrateAppearance({ theme: "dark", accent: "", textScale: 1.3 } as never).theme, "oledPurple");
  assert.equal(migrateAppearance({ theme: "dark", accent: "", textScale: 1.3 } as never).textScale, 1.3);
  assert.equal(migrateAppearance(undefined).theme, "oledPurple");
  // explicit choices
  assert.equal(migrateAppearance({ theme: "midnight" } as never).theme, "midnight");
  assert.equal(migrateAppearance({ theme: "light" } as never).themeChosen, true);
  const accent = migrateAppearance({ theme: "dark", accent: "#e57399" } as never);
  assert.equal(accent.theme, "dark");
  assert.equal(accent.accent, "#e57399");
  assert.equal(migrateAppearance({ theme: "dark", accent: "", themeChosen: true }).theme, "dark");
  // stable after migration (second start)
  const once = migrateAppearance({ theme: "dark", accent: "" } as never);
  assert.deepEqual(migrateAppearance(once), once);
  // unknown theme → default
  assert.equal(migrateAppearance({ theme: "neon" } as never).theme, "oledPurple");
});

// --- engine --------------------------------------------------------------------------------

const fixtureText = readFileSync("tests/fixtures/engine/manifest.json", "utf8");
const fixtureSig = readFileSync("tests/fixtures/engine/manifest.sig", "utf8");

test("engine: manifest signed by CI key verifies; tampering fails", () => {
  assert.ok(verifyManifestSignature(fixtureText, fixtureSig));
  assert.equal(verifyManifestSignature(fixtureText.replace("b10256", "b10257"), fixtureSig), false);
  assert.equal(verifyManifestSignature(fixtureText, "AAAA"), false);
  assert.equal(verifyManifestSignature(fixtureText, fixtureSig, Buffer.alloc(32).toString("base64")), false);
});

test("engine: manifest validation, compatibility and variant choice", () => {
  const m = parseManifest(JSON.parse(fixtureText));
  assert.equal(m.build, "b10256");
  assert.deepEqual(compatibility(m, { llamaRn: "0.12.9", reactNative: "0.83.10" }), { ok: true });
  assert.equal(compatibility(m, { llamaRn: "0.13.0", reactNative: "0.83.10" }).ok, false);
  assert.equal(compatibility(m, { llamaRn: "0.12.9", reactNative: "0.84.0" }).ok, false);
  // fixture has v8 + hexagon variants
  assert.equal(chooseVariant(m, "rnllama_jni_v8_2_dotprod_i8mm_hexagon_opencl"), "v8_2_dotprod_i8mm_hexagon_opencl");
  assert.equal(chooseVariant(m, "rnllama_jni_v8_2_dotprod"), "v8", "never a variant better than what the phone loaded");
  assert.equal(chooseVariant(m, undefined), "v8");
  assert.throws(() => parseManifest({ ...m, format: "x" }));
  assert.throws(() => parseManifest({ ...m, variants: { v8: { files: [m.variants.v8.files[0]] } } }), /incomplete/);
  assert.throws(() => parseManifest({ ...m, build: "../evil" }));
});

test("engine: streaming sha256 matches node:crypto", () => {
  const data = Buffer.from("x".repeat(3000) + "waidrin");
  const h = createSha256();
  h.updateBase64(data.subarray(0, 1024).toString("base64"));
  h.updateBase64(data.subarray(1024).toString("base64"));
  assert.equal(h.hex(), createHash("sha256").update(data).digest("hex"));
  assert.deepEqual(Buffer.from(fromBase64(data.toString("base64"))), data);
});

test("engine: catalog keeps only engine-* releases with a manifest, newest first", () => {
  const asset = (name: string) => ({ name, browser_download_url: `https://x/${name}` });
  const list = [
    { tag_name: "v0.7.0", assets: [asset("a.apk")] },
    { tag_name: "engine-b10256", published_at: "2026-12-04", assets: [asset("manifest.json"), asset("manifest.sig")] },
    { tag_name: "engine-b10400", published_at: "2026-12-05", assets: [asset("manifest.json"), asset("manifest.sig")] },
    { tag_name: "engine-b1", assets: [asset("manifest.json")] },
    { tag_name: "engine-b2", draft: true, assets: [asset("manifest.json"), asset("manifest.sig")] },
  ];
  assert.deepEqual(engineReleases(list).map((r) => r.build), ["b10400", "b10256"]);
});

const st = (o: Partial<Record<"active" | "good" | "broken" | "loading" | "rollback" | "loaded", string>>) =>
  parseState({ active: "", good: "", broken: "", loading: "", rollback: "", loaded: "", ...o });

test("engine state: smoke test needed only for a new, unverified, unbroken build", () => {
  assert.equal(needsSmokeTest(st({})), false);
  assert.equal(needsSmokeTest(st({ active: "b2" })), true);
  assert.equal(needsSmokeTest(st({ active: "b2", good: "b2" })), false);
  assert.equal(needsSmokeTest(st({ active: "b2", broken: "b1\nb2" })), false);
  assert.deepEqual(st({ rollback: "b2\ncrash", loaded: "bundled\nrnllama_jni_v8" }).rollback, { build: "b2", reason: "crash" });
});

test("engine state: smoke pass marks good; failure rolls back to the last good, else bundled", () => {
  assert.deepEqual(afterSmokeTest(st({ active: "b3", loading: "b3" }), "b3", true), [
    { file: "good", text: "b3" },
    { file: "loading", text: null },
  ]);
  const fail = afterSmokeTest(st({ active: "b3", good: "b2", loading: "b3" }), "b3", false, "no output");
  assert.deepEqual(fail.find((w) => w.file === "active"), { file: "active", text: "b2" });
  assert.deepEqual(fail.find((w) => w.file === "rollback"), { file: "rollback", text: "b3\nno output" });
  assert.equal(fail.find((w) => w.file === "broken")?.text, "b3");
  assert.equal(fail.find((w) => w.file === "loading")?.text, null);
  const noGood = afterSmokeTest(st({ active: "b3" }), "b3", false);
  assert.deepEqual(noGood.find((w) => w.file === "active"), { file: "active", text: null }, "back to the bundled engine");
});

test("engine state: activation, retry of a broken build, pruning and restart flag", () => {
  assert.deepEqual(activateWrites(st({ broken: "b1\nb2" }), "b2"), [
    { file: "active", text: "b2" },
    { file: "loading", text: null },
    { file: "broken", text: "b1" },
  ]);
  assert.deepEqual(activateWrites(st({ active: "b2" }), "")[0], { file: "active", text: null });
  assert.deepEqual(prunable(["b1", "b2", "b3"], st({ active: "b3", good: "b2" })), ["b1"]);
  assert.equal(restartPending(st({ active: "b3", loaded: "bundled\nv8" }), true), true);
  assert.equal(restartPending(st({ active: "b3", loaded: "b3\nv8" }), true), false);
  assert.equal(restartPending(st({ active: "", loaded: "bundled\nv8" }), true), false);
  assert.equal(restartPending(st({ active: "b3", loaded: "bundled\nv8" }), false), false, "stale loaded.txt from a previous run");
});

test("engine: the native patch and the restart module are in the repo", () => {
  const patch = readFileSync("patches/llama.rn+0.12.9.patch", "utf8");
  assert.ok(patch.includes("WaidrinEngine.tryLoad"));
  assert.ok(patch.includes("loading.txt") && patch.includes("rollback.txt"));
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(pkg.scripts.postinstall, "patch-package");
  assert.ok(readFileSync("modules/waidrin-restart/android/src/main/AndroidManifest.xml", "utf8").includes(":waidrin_restart"));
});

// --- navigation ----------------------------------------------------------------------------

const flat = (o: object, p = ""): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? flat(v as object, `${p}${k}.`) : [`${p}${k}`]));

test("navigation: every panel is reachable and every label exists in es + en", () => {
  const reach = reachablePanels();
  for (const id of Object.keys(PANELS) as PanelId[]) assert.ok(reach.has(id), `${id} reachable`);
  const keys = [
    ...TABS.map((t) => t.label),
    ...Object.values(PANELS).flatMap((p) => [p.title, ...(p.hint ? [p.hint] : [])]),
    ...MORE_GROUPS.map((g) => g.title),
    ...SETTINGS_CATEGORIES.flatMap((c) => [c.title, c.hint].filter((x): x is string => !!x)),
    ...["oledPurple", "dark", "light", "midnight", "custom"].map((n) => `appearance.theme_${n}`),
    ...CUSTOM_KEYS.map((k) => `appearance.color_${k}`),
  ];
  const enKeys = new Set(flat(en));
  const esKeys = new Set(flat(es));
  for (const k of keys) {
    assert.ok(enKeys.has(k), `en: ${k}`);
    assert.ok(esKeys.has(k), `es: ${k}`);
  }
  assert.equal(SETTINGS_CATEGORIES.length, 10);
});
