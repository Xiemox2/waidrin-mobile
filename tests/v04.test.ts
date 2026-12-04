// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit tests for v0.4 (Phase 3): ZIP export/import, branching, group chat turns,
// detailed settings (red dot), style, image and voice request builders.
// Run with: npm run test:unit

import assert from "node:assert/strict";
import { generateProtagonistPrompt, initialState, narratePrompt, setEngineHooks, type State } from "@waidrin/engine";
import { strToU8, unzipSync, zipSync } from "fflate";
import { cleanGroupReply, groupHistoryFor, groupSystemPrompt, isGroup, pickSpeakers } from "../src/chat/group";
import type { ChatMessage } from "../src/chat/types";
import { archiveFileName, exportGameZip, findConflict, importGameZip, uniqueName } from "../src/game/archive";
import {
  branchTree,
  checkpointBeforeEvent,
  currentBranch,
  deleteBranch,
  forkAt,
  recordCheckpoint,
  renameBranch,
  switchBranch,
} from "../src/game/branches";
import { base64ToBytes, bytesToBase64 } from "../src/game/cards";
import { defaultExtras } from "../src/game/memory";
import { type SaveMeta, snapshotEngine } from "../src/game/saves";
import { buildStyleText, DEFAULT_STYLE } from "../src/game/style";
import type { CharacterCard, GameExtrasData } from "../src/game/types";
import { DEFAULT_MEMORY_SETTINGS } from "../src/game/types";
import {
  buildA1111Request,
  buildLocalDreamRequest,
  buildOpenAIImageRequest,
  characterPrompt,
  generateImage,
  parseLocalDreamEvents,
  scenePrompt,
} from "../src/images/backends";
import { DEFAULT_IMAGE_SETTINGS, type ImageFetch } from "../src/images/types";
import { backendUnused, httpSamplerParams, imageUnused, llamaRnSamplerParams, memoryUnused, voiceUnused } from "../src/settings/samplers";
import { defaultSettings, NEUTRAL_SAMPLERS } from "../src/settings/store";
import { buildSpeechRequest, cleanForSpeech, DEFAULT_VOICE_SETTINGS, splitForSpeech } from "../src/voice/types";

const tests: [string, () => void | Promise<void>][] = [];
const test = (name: string, fn: () => void | Promise<void>) => tests.push([name, fn]);

function gameState(events = 3): State {
  const all: State["events"] = [
    { type: "location_change", locationIndex: 0, presentCharacterIndices: [0] },
    { type: "narration", text: "**Borin** te sirve cerveza.", locationIndex: 0, referencedCharacterIndices: [0] },
    { type: "action", action: "Preguntar por el mapa" },
    { type: "narration", text: "Borin te da un mapa.", locationIndex: 0, referencedCharacterIndices: [0] },
    { type: "action", action: "Salir al camino" },
    { type: "location_change", locationIndex: 1, presentCharacterIndices: [], summary: "Ayla consiguió un mapa." },
    { type: "narration", text: "El viento sopla.", locationIndex: 1, referencedCharacterIndices: [] },
  ];
  return snapshotEngine({
    ...initialState,
    view: "chat",
    language: "es",
    world: { name: "Varnholt", description: "Un mundo de islas." },
    protagonist: { name: "Ayla", gender: "female", race: "human", biography: "Una exploradora.", locationIndex: 0 },
    locations: [
      { name: "La Jarra Rota", type: "tavern", description: "Una taberna ruidosa." },
      { name: "Camino del Norte", type: "road", description: "Un camino frío." },
    ],
    characters: [{ name: "Borin", gender: "male", race: "dwarf", biography: "Tabernero.", locationIndex: 0 }],
    events: all.slice(0, events),
    actions: ["Mirar", "Hablar", "Irse"],
  });
}

function extras(turn: number, recent: string): GameExtrasData {
  const e = defaultExtras("es");
  return { ...e, turn, memory: { ...e.memory, recent }, lorebook: [] };
}

// --- ZIP export / import --------------------------------------------------------------

test("archive: export → import round trip keeps chat, memory, lorebook, characters, branches, images", () => {
  const engine = gameState(7);
  const ex: GameExtrasData = {
    ...extras(2, "Resumen reciente"),
    lorebook: [{ id: "l1", title: "Mapa", keywords: ["mapa"], content: "Un mapa del norte.", relevance: 70, enabled: true, constant: false, source: "user", updatedAt: 1 }],
    style: { ...DEFAULT_STYLE, tone: "oscuro" },
    images: [{ id: "i1", file: "i1.png", kind: "scene", subject: "La Jarra Rota", prompt: "tavern", backend: "a1111", width: 512, height: 512, createdAt: 1 }],
  };
  ex.timeline = recordCheckpoint(undefined, engine, ex, "Salir al camino");
  const meta = { id: "g1", name: "Mi partida", createdAt: 1, updatedAt: 2 };
  const zip = exportGameZip({ meta, data: { version: 1, engine, extras: ex }, images: [{ file: "i1.png", bytes: new Uint8Array([137, 80, 78, 71]) }], appVersion: "0.4.0" });
  const names = Object.keys(unzipSync(zip)).sort();
  for (const f of ["info.json", "metadata.json", "state.json", "chat.json", "characters.json", "lorebook.json", "memory.json", "summary.json", "vectors.json", "config.json", "branches.json", "images/index.json", "images/i1.png"]) {
    assert.ok(names.includes(f), `missing ${f}`);
  }
  const summary = JSON.parse(new TextDecoder().decode(unzipSync(zip)["summary.json"]));
  assert.equal(summary.scenes[0].summary, "Ayla consiguió un mapa.");
  assert.ok(!new TextDecoder().decode(unzipSync(zip)["state.json"]).includes("sk-"), "no api key");

  const all = importGameZip(zip);
  assert.equal(all.name, "Mi partida");
  assert.equal(all.originalId, "g1");
  assert.deepEqual(all.data.engine.events, engine.events);
  assert.equal(all.data.engine.protagonist.name, "Ayla");
  assert.equal(all.data.extras.memory.recent, "Resumen reciente");
  assert.equal(all.data.extras.lorebook[0].title, "Mapa");
  assert.equal(all.data.extras.style?.tone, "oscuro");
  assert.equal(all.data.extras.timeline?.branches.length, 1);
  assert.equal(all.images.length, 1);
  assert.deepEqual([...all.images[0].bytes], [137, 80, 78, 71]);

  const lean = importGameZip(zip, { branches: false, images: false, vectors: false });
  assert.equal(lean.data.extras.timeline, undefined);
  assert.equal(lean.images.length, 0);
  assert.deepEqual(lean.data.extras.images, undefined);
  // Model messages and the user's edits are always imported.
  assert.deepEqual(lean.data.engine.events, engine.events);
  assert.equal(lean.data.extras.lorebook.length, 1);
});

test("archive: rejects other ZIPs / damaged state; conflicts and names", () => {
  assert.throws(() => importGameZip(new Uint8Array([1, 2, 3])), /Not a ZIP/);
  assert.throws(() => importGameZip(zipSync({ "info.json": strToU8('{"format":"other"}') })), /not a Waidrin Mobile game/);
  const engine = gameState();
  const zip = exportGameZip({ meta: { id: "g1", name: "X", createdAt: 1, updatedAt: 1 }, data: { version: 1, engine, extras: extras(0, "") }, images: [], appVersion: "t" });
  const files = unzipSync(zip);
  files["state.json"] = strToU8(JSON.stringify({ view: "nope" }));
  assert.throws(() => importGameZip(zipSync(files)), /damaged/);

  const list = [
    { id: "g1", name: "Aventura" },
    { id: "g2", name: "Aventura (2)" },
  ] as SaveMeta[];
  assert.equal(findConflict(list, { name: "otra", originalId: "g1" })?.id, "g1");
  assert.equal(findConflict(list, { name: "aventura", originalId: "zz" })?.id, "g1");
  assert.equal(findConflict(list, { name: "Nueva", originalId: "zz" }), undefined);
  assert.equal(uniqueName(list, "Aventura"), "Aventura (3)");
  assert.equal(uniqueName(list, "Nueva"), "Nueva");
  assert.equal(archiveFileName("Mi partida!", new Date("2026-12-04T12:00:00Z")), "waidrin-Mi_partida-2026-12-04.zip");
});

test("base64: bytesToBase64 ↔ base64ToBytes", () => {
  const bytes = new Uint8Array(20000).map((_, i) => (i * 7) % 256);
  const b64 = bytesToBase64(bytes);
  assert.equal(b64, Buffer.from(bytes).toString("base64"));
  assert.deepEqual([...base64ToBytes(b64)], [...bytes]);
  assert.equal(bytesToBase64(new Uint8Array([1])), "AQ==");
});

// --- Branching / time travel ------------------------------------------------------------

test("branches: checkpoints, go back (fork), switch, rename, delete, prune", () => {
  let t = recordCheckpoint(undefined, gameState(2), extras(0, "r0"), "", 60, "Principal");
  t = recordCheckpoint(t, gameState(4), extras(1, "r1"), "Preguntar por el mapa");
  t = recordCheckpoint(t, gameState(7), extras(2, "r2"), "Salir al camino");
  const main = currentBranch(t);
  assert.equal(main.name, "Principal");
  assert.equal(main.checkpoints.length, 3);
  assert.equal(main.events.length, 7);

  // Going back to before "Salir al camino" (event index 4) → checkpoint 1 (4 events).
  const idx = checkpointBeforeEvent(main, 4);
  assert.equal(idx, 1);
  const fork = forkAt(t, idx, "Rama 2");
  assert.equal(fork.restore.engine.events.length, 4);
  assert.equal(fork.restore.extras.memory?.recent, "r1");
  assert.equal(fork.restore.extras.turn, 1);
  assert.deepEqual(fork.restore.engine.actions, ["Mirar", "Hablar", "Irse"]);
  t = fork.timeline;
  assert.equal(currentBranch(t).name, "Rama 2");
  assert.equal(t.branches.length, 2);

  // New turn on the branch; the main branch is untouched.
  const alt = { ...gameState(4), events: [...gameState(4).events, { type: "action" as const, action: "Quedarse" }] };
  t = recordCheckpoint(t, alt, extras(2, "alt"), "Quedarse");
  assert.equal(currentBranch(t).checkpoints.length, 3);
  assert.equal(t.branches.find((b) => b.id === main.id)?.events.length, 7);

  const back = switchBranch(t, main.id);
  assert.equal(back.restore.engine.events.length, 7);
  assert.equal(back.restore.extras.memory?.recent, "r2");
  t = back.timeline;
  const tree = branchTree(t);
  assert.deepEqual(
    tree.map((x) => [x.branch.name, x.depth]),
    [
      ["Principal", 0],
      ["Rama 2", 1],
    ],
  );
  t = renameBranch(t, tree[1].branch.id, "Alternativa");
  assert.equal(t.branches[1].name, "Alternativa");
  assert.throws(() => deleteBranch(t, t.currentBranchId), /cannot be deleted/);
  t = deleteBranch(t, tree[1].branch.id);
  assert.equal(t.branches.length, 1);

  // Pruning keeps the newest checkpoints; the timeline itself is never inside a checkpoint.
  let p = recordCheckpoint(undefined, gameState(1), extras(0, ""), "", 2);
  p = recordCheckpoint(p, gameState(2), extras(1, ""), "a", 2);
  p = recordCheckpoint(p, gameState(3), extras(2, ""), "b", 2);
  assert.deepEqual(
    currentBranch(p).checkpoints.map((c) => c.turn),
    [1, 2],
  );
  assert.equal(checkpointBeforeEvent(currentBranch(p), 0), -1);
  assert.ok(!("timeline" in currentBranch(p).checkpoints[0].extras));
});

// --- Group chat --------------------------------------------------------------------------

const card = (id: string, name: string, description = ""): CharacterCard => ({
  id,
  spec: "v2",
  name,
  description,
  personality: "",
  scenario: "",
  firstMessage: "",
  tags: [],
  book: [],
  importedAt: 0,
});
const ana = card("a", "Ana", "{{char}} es una maga.");
const bruno = card("b", "Bruno Ferro", "Un herrero.");
const cira = card("c", "Cira");
const members = [ana, bruno, cira];
const said = (speaker: CharacterCard, content: string): ChatMessage => ({ id: `m${content}`, role: "assistant", content, speakerId: speaker.id, speakerName: speaker.name, at: 1 });
const user = (content: string): ChatMessage => ({ id: `u${content}`, role: "user", content, at: 1 });

test("group: turn modes pick the right speakers", () => {
  assert.ok(isGroup({ members, card: ana }) && !isGroup({ card: ana }));
  const history = [user("hola"), said(ana, "Hola"), said(bruno, "Buenas")];
  assert.deepEqual(pickSpeakers(members, "roundRobin", history, "¿qué tal?").map((c) => c.name), ["Cira"]);
  assert.deepEqual(pickSpeakers(members, "roundRobin", [user("x")], "x").map((c) => c.name), ["Ana"]);
  assert.deepEqual(pickSpeakers(members, "all", history, "x").map((c) => c.name), ["Ana", "Bruno Ferro", "Cira"]);
  assert.deepEqual(pickSpeakers(members, "mention", history, "Oye cira, y tú Bruno, ¿venís?").map((c) => c.name), ["Cira", "Bruno Ferro"]);
  assert.deepEqual(pickSpeakers(members, "mention", history, "nadie").map((c) => c.name), ["Cira"]);
  assert.deepEqual(pickSpeakers(members, "manual", history, "Ana"), []);
});

test("group: each character sees its own lines as assistant, the rest as named user lines", () => {
  const history = [
    user("hola a todos"),
    said(ana, "¡Hola!"),
    { id: "tc", role: "assistant", content: "", toolCalls: [{ id: "c1", name: "dado", arguments: "{}" }], speakerId: "b", speakerName: "Bruno Ferro", at: 1 } as ChatMessage,
    { id: "tr", role: "tool", content: "6", toolCallId: "c1", toolName: "dado", speakerId: "b", at: 1 } as ChatMessage,
    said(bruno, "Saqué un 6."),
  ];
  const forAna = groupHistoryFor("a", history, "Leo", "a");
  assert.deepEqual(
    forAna.map((m) => [m.role, m.content]),
    [
      ["user", "Leo: hola a todos"],
      ["assistant", "¡Hola!"],
      ["user", "Bruno Ferro: Saqué un 6."],
    ],
  );
  const forBruno = groupHistoryFor("b", history, "Leo", "a");
  assert.equal(forBruno.filter((m) => m.role === "tool").length, 1);
  assert.equal(forBruno[1].content, "Ana: ¡Hola!");
  const sys = groupSystemPrompt({ speaker: ana, members, userName: "Leo", extra: "", agent: false });
  assert.match(sys, /You are Ana/);
  assert.match(sys, /Ana es una maga/);
  assert.match(sys, /Bruno Ferro: Un herrero/);
  assert.equal(cleanGroupReply("Bruno Ferro", "**Bruno Ferro**: Hola"), "Hola");
  assert.equal(cleanGroupReply("Ana", "Ana dice hola"), "Ana dice hola");
});

// --- Detailed settings / red dot -----------------------------------------------------------

test("settings: sampler params and the red dot for unused options", () => {
  assert.deepEqual(httpSamplerParams(NEUTRAL_SAMPLERS), {});
  assert.deepEqual(httpSamplerParams({ ...NEUTRAL_SAMPLERS, topP: 0.9, topK: 40, seed: 7, repeatPenalty: 1.1 }), { top_p: 0.9, top_k: 40, seed: 7, repeat_penalty: 1.1 });
  assert.deepEqual(llamaRnSamplerParams({ ...NEUTRAL_SAMPLERS, minP: 0.05, repeatPenalty: 1.1, presencePenalty: 0.2 }), { min_p: 0.05, penalty_repeat: 1.1, penalty_present: 0.2 });
  const openai = backendUnused("api", { ...defaultSettings.api, baseUrl: "https://api.openai.com/v1" });
  assert.equal(openai.topK, "unused.openaiIgnores");
  assert.equal(openai.presencePenalty, undefined);
  assert.equal(backendUnused("lan", defaultSettings.lan).topK, undefined, "llama.cpp server reads top_k");
  const dev = backendUnused("device", defaultSettings.device, null);
  assert.equal(dev.nCpuMoe, "unused.moeNoOffload");
  assert.equal(dev.loras, "unused.noLora");
  assert.equal(backendUnused("device", { ...defaultSettings.device, gpuLayers: 20 }, { expertCount: 0 } as never).nCpuMoe, "unused.notMoe");
  assert.equal(backendUnused("device", { ...defaultSettings.device, gpuLayers: 20 }, { expertCount: 64 } as never).nCpuMoe, undefined);
  const ld = imageUnused({ ...DEFAULT_IMAGE_SETTINGS, backend: "localdream" });
  assert.ok(ld.loras && ld.scale && !ld.steps);
  const api = imageUnused({ ...DEFAULT_IMAGE_SETTINGS, backend: "openai" });
  assert.ok(api.steps && api.negativePrompt);
  const webui = imageUnused({ ...DEFAULT_IMAGE_SETTINGS, backend: "a1111" });
  for (const k of ["model", "loras", "scale", "upscaler", "steps", "cfg", "sampler", "seed", "negativePrompt"]) assert.equal(webui[k], undefined, k);
  assert.ok(voiceUnused(DEFAULT_VOICE_SETTINGS).ttsUrl && !voiceUnused(DEFAULT_VOICE_SETTINGS).systemVoice);
  assert.ok(memoryUnused({ ...DEFAULT_MEMORY_SETTINGS, autoConsolidate: false }).consolidateEvery);
  assert.deepEqual(memoryUnused(DEFAULT_MEMORY_SETTINGS), {});
});

// --- Style + gender/race fix ----------------------------------------------------------------

test("style: text and engine hooks (narration style, no gender/race for the protagonist)", () => {
  assert.equal(buildStyleText(DEFAULT_STYLE), "");
  const text = buildStyleText({ ...DEFAULT_STYLE, tone: "oscuro", length: "short", pov: "third", extra: "Sin humor." });
  assert.match(text, /Tone: oscuro/);
  assert.match(text, /1 paragraph/);
  assert.match(text, /third person/);
  setEngineHooks({ getNarrationStyle: () => text, getProtagonistDescriptor: () => "human (you choose the gender)" });
  try {
    const state = { ...gameState(3), inputLength: 8192 } as State;
    const narration = narratePrompt(state, "Mirar").user;
    assert.match(narration, /Style for this game/);
    assert.match(narration, /Sin humor\./);
    const proto = generateProtagonistPrompt(state).user;
    assert.match(proto, /Create a human \(you choose the gender\) protagonist/);
    assert.doesNotMatch(proto, /female human/);
  } finally {
    setEngineHooks({});
  }
});

// --- Images ----------------------------------------------------------------------------

test("images: request builders for Local Dream, WebUI (LoRAs, hires) and OpenAI", () => {
  const s = { ...DEFAULT_IMAGE_SETTINGS, stylePrompt: "anime", seed: 42, loras: [{ name: "detail", weight: 0.7, enabled: true }, { name: "off", weight: 1, enabled: false }], scale: 2, model: "dreamshaper" };
  const ld = buildLocalDreamRequest(s, "a tavern");
  assert.equal(ld.url, "http://127.0.0.1:8081/generate");
  assert.equal(ld.body.prompt, "anime, a tavern");
  assert.equal(ld.body.output_format, "png");
  assert.equal(ld.body.seed, 42);
  const a = buildA1111Request({ ...s, a1111Url: "http://pc:7860/" }, "a tavern");
  assert.equal(a.url, "http://pc:7860/sdapi/v1/txt2img");
  assert.equal(a.body.prompt, "anime, a tavern <lora:detail:0.7>");
  assert.equal(a.body.enable_hr, true);
  assert.equal(a.body.hr_scale, 2);
  assert.deepEqual(a.body.override_settings, { sd_model_checkpoint: "dreamshaper" });
  const o = buildOpenAIImageRequest(s, "x");
  assert.equal(o.body.size, "512x512");
  assert.equal(o.body.response_format, "b64_json");
  assert.match(scenePrompt({ name: "La Jarra", type: "tavern", description: "Ruidosa" }, "Varnholt"), /tavern called La Jarra/);
  assert.match(characterPrompt({ name: "Ana", gender: "male", race: "human", biography: "Una elfa arquera" }), /Una elfa arquera/);
});

test("images: parsing responses with a fake server", async () => {
  const sse = [
    'event: progress\ndata: {"step":1,"total_steps":2,"type":"progress"}',
    'event: progress\ndata: {"step":2,"total_steps":2,"type":"progress"}',
    'event: complete\ndata: {"type":"complete","image":"iVBORw0=","format":"png","seed":5,"width":512,"height":768}',
  ].join("\n\n");
  const steps: number[] = [];
  const parsed = parseLocalDreamEvents(sse, (s) => steps.push(s));
  assert.deepEqual(steps, [1, 2]);
  assert.equal(parsed?.height, 768);
  assert.throws(() => parseLocalDreamEvents('event: error\ndata: {"type":"error","message":"OOM"}'), /Local Dream: OOM/);

  const seen: { url: string; body: Record<string, unknown>; auth?: string }[] = [];
  const fake = (reply: string, ok = true): ImageFetch => async (url, init) => {
    seen.push({ url, body: JSON.parse(init.body ?? "{}"), auth: init.headers.Authorization });
    return { ok, status: ok ? 200 : 500, text: async () => reply };
  };
  const ld = await generateImage(DEFAULT_IMAGE_SETTINGS, "x", { fetch: fake(sse) });
  assert.equal(ld.base64, "iVBORw0=");
  const a = await generateImage({ ...DEFAULT_IMAGE_SETTINGS, backend: "a1111" }, "x", { fetch: fake(JSON.stringify({ images: ["AAAA"] })) });
  assert.equal(a.base64, "AAAA");
  const o = await generateImage({ ...DEFAULT_IMAGE_SETTINGS, backend: "openai" }, "x", { fetch: fake(JSON.stringify({ data: [{ b64_json: "BBBB" }] })), apiKey: "k" });
  assert.equal(o.base64, "BBBB");
  assert.equal(seen.at(-1)?.auth, "Bearer k");
  await assert.rejects(generateImage({ ...DEFAULT_IMAGE_SETTINGS, backend: "a1111" }, "x", { fetch: fake("boom", false) }), /HTTP 500/);
  await assert.rejects(generateImage({ ...DEFAULT_IMAGE_SETTINGS, backend: "device" }, "x", { fetch: fake("") }), /not available yet/);
});

// --- Voice -----------------------------------------------------------------------------

test("voice: text cleanup, splitting and the speech request", () => {
  assert.equal(cleanForSpeech("**Borin** dice: _hola_ <think>x</think>"), "Borin dice: hola");
  const parts = splitForSpeech("Frase uno. ".repeat(500), 1000);
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 1000 && p.endsWith(".")));
  const r = buildSpeechRequest({ ...DEFAULT_VOICE_SETTINGS, ttsUrl: "http://pc:8880/v1/" }, "Hola");
  assert.equal(r.url, "http://pc:8880/v1/audio/speech");
  assert.deepEqual(r.body, { model: "kokoro", input: "Hola", voice: "ef_dora", response_format: "mp3", speed: 1 });
});

// --- runner ----------------------------------------------------------------------------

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
