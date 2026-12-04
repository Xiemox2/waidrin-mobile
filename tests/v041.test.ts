// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit tests for v0.4.1: Nightmare Mobile backend and the orchestration with the image
// apps on this phone (free the text model → open the app → wait → generate → come back →
// reload), all with mocks. Run with: npm run test:unit

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { deviceGateState, enterDevice, holdDevice, waitDeviceIdle } from "../src/backends/device/gate";
import { IMAGE_APP_PACKAGES, IMAGE_APPS, imageRunsOnPhone } from "../src/images/apps";
import { buildNightmareRequest, generateImage } from "../src/images/backends";
import { ImageAppError, type OrchestratorDeps, prepareImageApp, runImageSession } from "../src/images/orchestrator";
import { DEFAULT_IMAGE_SETTINGS, type ImageFetch, type ImageSettings } from "../src/images/types";
import { imageUnused } from "../src/settings/samplers";

const tests: [string, () => void | Promise<void>][] = [];
const test = (name: string, fn: () => void | Promise<void>) => tests.push([name, fn]);

type Reply = { status: number; body: string } | "refused";

/** A fake phone: an image app that starts answering some polls after it is opened. */
function world(opts: {
  installed?: boolean;
  serverUp?: boolean;
  upAfterPolls?: number;
  textOnDevice?: boolean;
  textLoaded?: boolean;
  reloadFails?: boolean;
  routes?: (url: string, method: string, body: string, w: { opened: boolean; polls: number }) => Reply | undefined;
}) {
  const log: string[] = [];
  const state = { opened: false, polls: 0, up: opts.serverUp ?? false, clock: 0, textLoaded: opts.textLoaded ?? true, holds: 0 };
  const fetch: ImageFetch = async (url, init) => {
    log.push(`${init.method} ${url.replace(/^http:\/\/127\.0\.0\.1:\d+/, "")}`);
    const custom = opts.routes?.(url, init.method, init.body ?? "", state);
    const reply: Reply = custom ?? (state.up ? { status: 200, body: url.endsWith("/info") ? '{"app":"nightmare","api":1}' : "{}" } : "refused");
    if (reply === "refused") throw new Error("Network request failed");
    return { ok: reply.status < 400, status: reply.status, text: async () => reply.body };
  };
  const deps: OrchestratorDeps = {
    fetch,
    textOnDevice: () => opts.textOnDevice ?? true,
    textLoaded: () => state.textLoaded,
    holdText: async () => {
      state.holds++;
      log.push("hold");
      return () => {
        state.holds--;
        log.push("unhold");
      };
    },
    releaseText: async () => {
      state.textLoaded = false;
      log.push("release");
    },
    reloadText: async () => {
      log.push("reload");
      if (opts.reloadFails) throw new Error("out of memory");
      state.textLoaded = true;
    },
    isInstalled: async (pkg) => {
      log.push(`installed? ${pkg}`);
      return opts.installed ?? true;
    },
    openApp: async (pkg) => {
      log.push(`open ${pkg}`);
      state.opened = true;
    },
    returnToApp: async () => {
      log.push("return");
    },
    sleep: async (ms) => {
      state.clock += ms;
      if (state.opened) {
        state.polls++;
        if (state.polls >= (opts.upAfterPolls ?? 2)) state.up = true;
      }
    },
    now: () => state.clock,
  };
  return { deps, log, state };
}

const ld: ImageSettings = { ...DEFAULT_IMAGE_SETTINGS, backend: "localdream", waitTimeoutSec: 30 };
const nm: ImageSettings = { ...DEFAULT_IMAGE_SETTINGS, backend: "nightmare", waitTimeoutSec: 30 };

// --- the apps -----------------------------------------------------------------------------

test("apps: real package names, download pages and the <queries> plugin list", () => {
  assert.equal(IMAGE_APPS.localdream.packageName, "io.github.xororz.localdream");
  assert.equal(IMAGE_APPS.nightmare.packageName, "com.abrah.nightmare");
  assert.match(IMAGE_APPS.nightmare.downloadUrl, /github\.com\/AbrahamPaulJ\/nightmare-mobile\/releases/);
  const plugin = createRequire(import.meta.url)("../plugins/withPackageQueries.js");
  assert.deepEqual([...plugin.DEFAULT_PACKAGES].sort(), [...IMAGE_APP_PACKAGES].sort());
  assert.ok(imageRunsOnPhone(ld) && imageRunsOnPhone(nm));
  assert.ok(!imageRunsOnPhone({ ...DEFAULT_IMAGE_SETTINGS, backend: "a1111", a1111Url: "http://192.168.1.5:7860" }));
  assert.ok(imageRunsOnPhone({ ...DEFAULT_IMAGE_SETTINGS, backend: "a1111", a1111Url: "http://localhost:7860" }));
  assert.ok(!imageRunsOnPhone({ ...ld, localDreamUrl: "http://192.168.1.9:8081" }));
});

// --- orchestration -------------------------------------------------------------------------

test("orchestrator: free text model → open app → wait → generate → come back (lazy reload)", async () => {
  const w = world({ upAfterPolls: 3 });
  const r = await runImageSession(ld, w.deps, async () => {
    w.log.push("GENERATE");
    return 42;
  });
  assert.equal(r.value, 42);
  assert.deepEqual([r.released, r.opened, r.reloaded], [true, true, false]);
  const order = w.log.filter((l) => !l.startsWith("GET"));
  assert.deepEqual(order, ["hold", "release", "installed? io.github.xororz.localdream", "open io.github.xororz.localdream", "GENERATE", "return", "unhold"]);
  assert.ok(w.log.filter((l) => l === "GET /health").length >= 3, "polls /health");
  assert.equal(w.state.textLoaded, false, "lazy: loads on the next turn");
  assert.equal(w.state.holds, 0);
});

test("orchestrator: immediate reload, and a failed reload is reported without losing the image", async () => {
  const ok = world({ serverUp: true });
  const r = await runImageSession({ ...nm, reloadMode: "immediate" }, ok.deps, async () => "img");
  assert.deepEqual([r.released, r.opened, r.reloaded], [true, false, true]);
  assert.ok(!ok.log.includes("return"), "nothing opened, nothing to come back from");
  assert.ok(ok.log.indexOf("unhold") < ok.log.indexOf("reload"), "unblocked before reloading");
  const bad = world({ serverUp: true, reloadFails: true });
  const r2 = await runImageSession({ ...nm, reloadMode: "immediate" }, bad.deps, async () => "img");
  assert.equal(r2.value, "img");
  assert.equal(r2.reloadError, "out of memory");
});

test("orchestrator: no release when the text model is not on the phone or the image server is a PC", async () => {
  const api = world({ serverUp: true, textOnDevice: false });
  const r = await runImageSession(ld, api.deps, async () => 1);
  assert.equal(r.released, false);
  assert.ok(!api.log.includes("hold"));
  const pc = world({});
  const r2 = await runImageSession({ ...DEFAULT_IMAGE_SETTINGS, backend: "a1111", a1111Url: "http://192.168.1.5:7860" }, pc.deps, async () => 2);
  assert.deepEqual([r2.released, r2.opened], [false, false]);
  assert.deepEqual(pc.log, [], "a PC server is not probed or opened");
  const notLoaded = world({ serverUp: true, textLoaded: false });
  const r3 = await runImageSession(ld, notLoaded.deps, async () => 3);
  assert.equal(r3.released, false);
  assert.ok(notLoaded.log.includes("hold"), "still blocks loading while the image is made");
  const off = world({ serverUp: true });
  assert.equal((await runImageSession({ ...ld, releaseTextModel: false }, off.deps, async () => 4)).released, false);
});

test("orchestrator: errors — not installed, server not answering, auto-open off", async () => {
  const missing = world({ installed: false });
  await assert.rejects(
    runImageSession(nm, missing.deps, async () => 1),
    (e: unknown) => e instanceof ImageAppError && e.code === "notInstalled" && e.app.id === "nightmare",
  );
  assert.equal(missing.state.holds, 0, "text model unblocked after an error");
  assert.ok(!missing.log.some((l) => l.startsWith("open")));

  const never = world({ upAfterPolls: 10_000 });
  await assert.rejects(
    runImageSession({ ...ld, waitTimeoutSec: 10, reloadMode: "immediate" }, never.deps, async () => 1),
    (e: unknown) => e instanceof ImageAppError && e.code === "serverTimeout",
  );
  assert.ok(never.state.clock >= 10_000 && never.state.clock < 13_000, "gave up at the timeout");
  assert.ok(never.log.includes("reload"), "immediate mode reloads even after an error");

  const manual = world({});
  await assert.rejects(
    prepareImageApp({ ...ld, autoOpenApp: false }, manual.deps),
    (e: unknown) => e instanceof ImageAppError && e.code === "notRunning",
  );
});

test("orchestrator: Nightmare is only 'up' when /info says app = nightmare", async () => {
  const other = world({ routes: (url) => (url.endsWith("/info") ? { status: 200, body: '{"app":"localdream"}' } : undefined), upAfterPolls: 1 });
  await assert.rejects(
    prepareImageApp({ ...nm, waitTimeoutSec: 5 }, other.deps),
    (e: unknown) => e instanceof ImageAppError && e.code === "serverTimeout",
  );
});

test("orchestrator: Local Dream host mode loads the chosen model (/select) and waits for it", async () => {
  let selected = "";
  const w = world({
    serverUp: true,
    routes: (url, method, body) => {
      if (url.endsWith("/status")) {
        return selected
          ? { status: 200, body: JSON.stringify({ state: "running", serving_model_id: selected }) }
          : { status: 200, body: JSON.stringify({ state: "idle", serving_model_id: null }) };
      }
      if (url.endsWith("/select") && method === "POST") {
        selected = (JSON.parse(body) as { model_id: string }).model_id;
        return { status: 200, body: '{"ok":true}' };
      }
      return undefined;
    },
  });
  const s = { ...ld, localDreamModelId: "anythingv5", width: 512, height: 768 };
  const r = await runImageSession(s, w.deps, async () => "x");
  assert.equal(selected, "anythingv5");
  assert.ok(w.log.includes("POST /select"));
  assert.equal(r.opened, false, "host mode answered: the model is loaded without opening the app");

  // Already serving that model: nothing to do.
  const ready = world({ serverUp: true, routes: (url) => (url.endsWith("/status") ? { status: 200, body: '{"state":"running","serving_model_id":"anythingv5"}' } : undefined) });
  const r2 = await runImageSession(s, ready.deps, async () => "y");
  assert.equal(r2.opened, false);
  assert.ok(!ready.log.includes("POST /select"));

  // The model fails to start.
  let asked = false;
  const failing = world({
    serverUp: true,
    routes: (url, method) => {
      if (url.endsWith("/status")) return { status: 200, body: asked ? '{"state":"error","message":"QNN init failed","error_model_id":"anythingv5"}' : '{"state":"idle"}' };
      if (method === "POST") {
        asked = true;
        return { status: 200, body: "{}" };
      }
      return undefined;
    },
  });
  await assert.rejects(runImageSession(s, failing.deps, async () => 1), (e: unknown) => e instanceof ImageAppError && e.code === "modelLoad" && /QNN init failed/.test(e.message));

  // Host mode off (no control port): falls back to waiting for /health.
  const noHost = world({ upAfterPolls: 2, routes: (url) => (url.endsWith("/status") ? "refused" : undefined) });
  const r3 = await runImageSession({ ...s, waitTimeoutSec: 5 }, noHost.deps, async () => "z");
  assert.equal(r3.value, "z");
});

// --- gate around llama.rn ------------------------------------------------------------------

test("gate: a hold blocks new text work and waits for running work", async () => {
  const leave = await enterDevice();
  const unhold = holdDevice();
  let idle = false;
  const idleP = waitDeviceIdle().then(() => (idle = true));
  let entered = false;
  const next = enterDevice().then((l) => {
    entered = true;
    return l;
  });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(idle, false);
  leave();
  await idleP;
  assert.equal(idle, true);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(entered, false, "blocked while held");
  unhold();
  (await next)();
  assert.equal(entered, true);
  assert.deepEqual(deviceGateState(), { active: 0, holds: 0 });
});

// --- Nightmare backend -----------------------------------------------------------------------

test("nightmare: Automatic1111 request with token, checkpoint, no LoRA tags / hires", async () => {
  const s = { ...nm, model: "dreamshaper8", loras: [{ name: "detail", weight: 1, enabled: true }], scale: 2, sampler: "DPM++ 2M Karras", seed: 7 };
  const req = buildNightmareRequest(s, "a castle");
  assert.equal(req.url, "http://127.0.0.1:8820/sdapi/v1/txt2img");
  assert.doesNotMatch(String(req.body.prompt), /<lora:/);
  assert.equal(req.body.enable_hr, undefined);
  assert.deepEqual(req.body.override_settings, { sd_model_checkpoint: "dreamshaper8" });
  assert.equal(req.body.sampler_name, "DPM++ 2M Karras");

  const seen: { url: string; auth?: string }[] = [];
  const fetch: ImageFetch = async (url, init) => {
    seen.push({ url, auth: init.headers.Authorization });
    if (url.endsWith("/progress")) return { ok: true, status: 200, text: async () => '{"progress":0.5}' };
    await new Promise((r) => setTimeout(r, 30));
    return { ok: true, status: 200, text: async () => JSON.stringify({ images: ["iVBORw0KGgo="], info: "{}" }) };
  };
  const progress: number[] = [];
  const img = await generateImage(s, "a castle", { fetch, token: "tok", onProgress: (p) => progress.push(p), progressPollMs: 5 });
  assert.equal(img.base64, "iVBORw0KGgo=");
  assert.ok(seen.every((x) => x.auth === "Bearer tok"));
  assert.ok(progress.includes(50), "progress from /sdapi/v1/progress");

  const denied: ImageFetch = async () => ({ ok: false, status: 401, text: async () => '{"error":"a token is needed"}' });
  await assert.rejects(generateImage(s, "x", { fetch: denied }), /token/);
});

test("settings: red dot for the orchestration options", () => {
  assert.equal(imageUnused(ld, false).releaseTextModel, "unused.textNotOnDevice");
  assert.equal(imageUnused(ld, true).releaseTextModel, undefined);
  assert.equal(imageUnused({ ...ld, releaseTextModel: false }, true).reloadMode, "unused.releaseOff");
  assert.equal(imageUnused({ ...DEFAULT_IMAGE_SETTINGS, backend: "openai" }, true).autoOpenApp, "unused.notPhoneApp");
  assert.equal(imageUnused({ ...DEFAULT_IMAGE_SETTINGS, backend: "openai" }, true).releaseTextModel, "unused.imageNotOnPhone");
  assert.equal(imageUnused({ ...nm, autoOpenApp: false }, true).returnToApp, "unused.autoOpenOff");
  assert.equal(imageUnused(nm, true).model, undefined, "Nightmare takes a checkpoint");
  assert.equal(imageUnused(nm, true).loras, "unused.nmLoras");
});

// --- runner --------------------------------------------------------------------------------

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log(`ok - ${name}`);
    } catch (e) {
      failed++;
      console.error(`FAIL - ${name}`);
      console.error(e);
    }
  }
  console.log(`\n${tests.length - failed}/${tests.length} passed`);
  if (failed > 0) process.exit(1);
})();
