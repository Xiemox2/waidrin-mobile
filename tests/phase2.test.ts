// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit tests for the Phase 2 logic (memory, lorebook, cards, saves, engine hooks).
// Run with: npm run test:unit

import assert from "node:assert/strict";
import {
  type FetchLike,
  getState,
  initialState,
  narratePrompt,
  next,
  OpenAICompatibleBackend,
  setEngineHooks,
  type State,
} from "@waidrin/engine";
import {
  base64ToBytes,
  cardToCharacter,
  cardToLoreEntries,
  fillPlaceholders,
  cardEngineTraits,
  parseCardFile,
  parseCardJson,
  readPngTextChunks,
  utf8Decode,
} from "../src/game/cards";
import { buildConsolidationPrompt, ConsolidationSchema } from "../src/game/consolidation";
import { findActiveEntries, newEntry, parseKeywordList, selectWithinBudget, upsertEntry } from "../src/game/lorebook";
import {
  applyConsolidation,
  buildInjection,
  buildScanText,
  captureSceneSummaries,
  defaultExtras,
  effectiveBudgets,
  registerCategory,
  trimRecent,
} from "../src/game/memory";
import { memorySaveStorage, SaveManager, snapshotEngine } from "../src/game/saves";
import { approxTokens, countKeywordHits, extractKeywords, normalizeForMatch, truncateToTokens } from "../src/game/text";
import { DEFAULT_MEMORY_SETTINGS } from "../src/game/types";

const tests: [string, () => void | Promise<void>][] = [];
const test = (name: string, fn: () => void | Promise<void>) => tests.push([name, fn]);

// --- helpers ---------------------------------------------------------------------

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function b64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

function pngWith(chunks: { type: string; data: Uint8Array }[]): Uint8Array {
  const parts: number[] = [137, 80, 78, 71, 13, 10, 26, 10];
  const push = (type: string, data: Uint8Array) => {
    const len = data.length;
    parts.push((len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255);
    for (const c of type) parts.push(c.charCodeAt(0));
    parts.push(...data);
    parts.push(0, 0, 0, 0); // CRC (not checked)
  };
  push("IHDR", new Uint8Array(13));
  for (const c of chunks) push(c.type, c.data);
  push("IEND", new Uint8Array(0));
  return new Uint8Array(parts);
}

function tEXt(keyword: string, text: string): { type: string; data: Uint8Array } {
  return { type: "tEXt", data: new Uint8Array([...bytesOf(keyword), 0, ...bytesOf(text)]) };
}

function gameState(): State {
  return {
    ...initialState,
    view: "chat",
    language: "es",
    inputLength: 8192,
    world: { name: "Varnholt", description: "Un mundo de islas." },
    protagonist: { name: "Ayla", gender: "female", race: "elf", biography: "Una exploradora.", locationIndex: 1 },
    locations: [
      { name: "La Jarra Rota", type: "tavern", description: "Una taberna ruidosa." },
      { name: "Camino del Norte", type: "road", description: "Un camino frío." },
    ],
    characters: [
      { name: "Borin Piedra", gender: "male", race: "dwarf", biography: "Tabernero.", locationIndex: 0 },
      { name: "Élara", gender: "female", race: "elf", biography: "Arquera.", locationIndex: 1 },
    ],
    events: [
      { type: "location_change", locationIndex: 0, presentCharacterIndices: [0, 1] },
      { type: "narration", text: "**Borin** te sirve cerveza.", locationIndex: 0, referencedCharacterIndices: [0] },
      { type: "action", action: "Preguntar por el mapa" },
      { type: "narration", text: "**Élara** te muestra el mapa del Norte.", locationIndex: 0, referencedCharacterIndices: [1] },
      {
        type: "location_change",
        locationIndex: 1,
        presentCharacterIndices: [1],
        summary: "Ayla conoció a Borin y a Élara en la taberna. Élara tiene un mapa.",
      },
      { type: "narration", text: "El viento sopla en el camino.", locationIndex: 1, referencedCharacterIndices: [] },
    ],
  };
}

// --- text --------------------------------------------------------------------------

test("text: tokens, truncation, accents and keywords", () => {
  assert.equal(approxTokens("abcdef"), 2);
  const long = "Uno dos tres. ".repeat(100);
  const start = truncateToTokens(long, 20);
  const end = truncateToTokens(long, 20, "end");
  assert.ok(start.length <= 61 && start.endsWith("…"));
  assert.ok(end.length <= 61 && end.startsWith("…"));
  assert.equal(normalizeForMatch("ÉLARA Ñandú"), "elara nandu");
  const hay = normalizeForMatch("Élara habló con Elarasa y con elara.");
  assert.equal(countKeywordHits(hay, "Elara"), 2); // not "Elarasa"
  assert.equal(countKeywordHits(normalizeForMatch("el Camino del Norte"), "camino del norte"), 1);
  const kws = extractKeywords("Ayla habló con Borin. Luego Borin y Élara fueron a Varnholt con Borin.", 3, ["Ayla"]);
  assert.equal(kws[0], "Borin");
  assert.ok(!kws.includes("Ayla"));
});

// --- lorebook ----------------------------------------------------------------------

test("lorebook: activation, ranking, budget and upsert", () => {
  const a = newEntry({ title: "Borin", keywords: ["Borin", "tabernero"], content: "Enano tabernero.", relevance: 50 });
  const b = newEntry({ title: "Mapa", keywords: ["mapa"], content: "Mapa del Norte.", relevance: 90 });
  const c = newEntry({ title: "Reglas", keywords: [], content: "Siempre llueve.", constant: true, relevance: 10 });
  const d = newEntry({ title: "Oculto", keywords: ["borin"], content: "No debería salir.", enabled: false });
  const active = findActiveEntries([a, b, c, d], "Borin le da el MAPA a Borin");
  assert.deepEqual(active.map((s) => s.entry.title), ["Reglas", "Mapa", "Borin"]);
  assert.equal(active[2].hits, 2);
  const { selected } = selectWithinBudget(active, approxTokens("[Reglas] Siempre llueve.") + 2);
  assert.deepEqual(selected.map((s) => s.entry.title), ["Reglas"]);
  const merged = upsertEntry([a], newEntry({ title: "borín", keywords: ["Piedra"], content: "Nuevo texto", relevance: 80 }));
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, a.id);
  assert.deepEqual(merged[0].keywords, ["Borin", "tabernero", "Piedra"]);
  assert.equal(merged[0].relevance, 80);
  assert.deepEqual(parseKeywordList("Borin, borín ; mapa\nNorte,"), ["Borin", "mapa", "Norte"]);
});

// --- memory ------------------------------------------------------------------------

test("memory: budgets are scaled to the model's input", () => {
  const big = effectiveBudgets(DEFAULT_MEMORY_SETTINGS, 100000);
  assert.deepEqual([big.macro, big.recent, big.immediate, big.lore], [5000, 3000, 2000, 1500]);
  const small = effectiveBudgets(DEFAULT_MEMORY_SETTINGS, 8192);
  assert.equal(small.cap, Math.floor(8192 * 0.4));
  assert.ok(small.macro + small.recent + small.immediate + small.lore <= small.cap);
  assert.ok(small.macro > small.recent && small.recent > small.immediate);
  const off = effectiveBudgets({ ...DEFAULT_MEMORY_SETTINGS, memoryEnabled: false }, 8192);
  assert.equal(off.macro + off.recent + off.immediate, 0);
});

test("memory: injection text, scan text and recent trimming", () => {
  const extras = defaultExtras("es");
  extras.memory.macro[0].content = "Varnholt es un archipiélago.";
  extras.memory.recent = "Ayla llegó a la taberna.";
  extras.memory.immediate = "Ayla está en el camino con Élara.";
  extras.lorebook = [newEntry({ title: "Élara", keywords: ["Elara"], content: "Arquera con un mapa." })];
  const state = gameState();
  const scan = buildScanText(state.events, 3, "Hablar con Elara");
  const inj = buildInjection(extras, DEFAULT_MEMORY_SETTINGS, 8192, scan);
  assert.match(inj.text, /\[Mundo\] Varnholt es un archipiélago\./);
  assert.match(inj.text, /Recent events/);
  assert.match(inj.text, /Current situation/);
  assert.match(inj.text, /\[Élara\] Arquera con un mapa\./);
  assert.equal(inj.entries.length, 1);
  assert.ok(!/[^\n]\n[^\n]/.test(inj.text.replace(/\n\n/g, "")), "only blank-line separators");
  const { kept, overflow } = trimRecent("uno uno uno uno\n\ndos dos dos dos\n\ntres tres tres", 6);
  assert.deepEqual(overflow, ["uno uno uno uno", "dos dos dos dos"]);
  assert.equal(kept, "tres tres tres");
});

test("memory: automatic scene summaries go to Recent and the lorebook once", () => {
  const state = gameState();
  const extras = captureSceneSummaries(defaultExtras("es"), state, DEFAULT_MEMORY_SETTINGS, "es");
  assert.match(extras.memory.recent, /^\[Escena: La Jarra Rota\] Ayla conoció/);
  assert.equal(extras.scenesProcessed, 1);
  const lore = extras.lorebook.find((e) => e.source === "scene");
  assert.ok(lore);
  assert.deepEqual(lore.keywords, ["La Jarra Rota", "Borin", "Élara"]);
  const again = captureSceneSummaries(extras, state, DEFAULT_MEMORY_SETTINGS, "es");
  assert.equal(again.lorebook.length, extras.lorebook.length);
  assert.equal(again.memory.recent, extras.memory.recent);
});

test("memory: consolidation registers new categories and fills the lorebook", () => {
  let extras = defaultExtras("es");
  extras = { ...extras, turn: 20 };
  const result = ConsolidationSchema.parse({
    immediate: "Ayla y Élara caminan hacia el norte.",
    recent: "Ayla consiguió un mapa.",
    macro: [
      { category: "Trama", content: "Buscar la torre del norte." },
      { category: "Facciones", content: "La Guardia Gris vigila los caminos." },
    ],
    newCategories: ["Inventario"],
    lore: [{ title: "Guardia Gris", keywords: ["Guardia Gris"], content: "Soldados del norte.", relevance: 75 }],
  });
  const out = applyConsolidation(extras, result, DEFAULT_MEMORY_SETTINGS, "es", { eventIndex: 6, protagonistName: "Ayla" });
  const names = out.memory.macro.map((c) => c.name);
  assert.deepEqual(names, ["Mundo", "Protagonista", "Personajes", "Trama", "Inventario", "Facciones"]);
  assert.equal(out.memory.macro.find((c) => c.name === "Facciones")?.origin, "model");
  assert.equal(out.memory.macro.find((c) => c.name === "Trama")?.content, "Buscar la torre del norte.");
  assert.equal(out.memory.immediate, "Ayla y Élara caminan hacia el norte.");
  assert.match(out.memory.recent, /^\[Turnos 1-20\] Ayla consiguió un mapa\./);
  assert.equal(out.lorebook[0].title, "Guardia Gris");
  assert.equal(out.lastConsolidationTurn, 20);
  assert.equal(out.consolidatedEventIndex, 6);
  assert.deepEqual(out.consolidations.at(-1)?.newCategories, ["Inventario", "Facciones"]);
  assert.equal(registerCategory(out.memory.macro, "facciones", "user", 1).length, out.memory.macro.length);
  const prompt = buildConsolidationPrompt(gameState(), extras, DEFAULT_MEMORY_SETTINGS, "es");
  assert.match(prompt.user, /Registered long-term \(macro\) categories: Mundo, Protagonista, Personajes, Trama/);
  assert.match(prompt.user, /> Ayla: Preguntar por el mapa/);
  assert.match(prompt.system, /Spanish/);
});

// --- cards -------------------------------------------------------------------------

const v2 = {
  spec: "chara_card_v2",
  spec_version: "2.0",
  data: {
    name: "Seraphina",
    description: "{{char}} is a female elf healer who protects {{user}}.",
    personality: "Kind, brave.",
    scenario: "A forest glade.",
    first_mes: "Hello {{user}}!",
    tags: ["female", "elf"],
    character_book: {
      entries: [
        { keys: ["Eldergrove"], content: "{{char}}'s home forest.", enabled: true, insertion_order: 60, name: "Eldergrove" },
        { keys: ["x"], content: "", enabled: true },
      ],
    },
  },
};

test("cards: V1/V2/V3 JSON", () => {
  const c2 = parseCardFile(bytesOf(JSON.stringify(v2)));
  assert.equal(c2.spec, "v2");
  assert.equal(c2.name, "Seraphina");
  assert.equal(c2.book.length, 1);
  const c3 = parseCardJson({ spec: "chara_card_v3", spec_version: "3.0", data: { ...v2.data, name: "Nyx", nickname: "Nix" } });
  assert.equal(c3.spec, "v3");
  assert.equal(c3.nickname, "Nix");
  const c1 = parseCardJson({ name: "Old", description: "Old style card", first_mes: "Hi" });
  assert.equal(c1.spec, "v1");
  assert.throws(() => parseCardJson({ spec: "chara_card_v2", data: {} }), /no name/);
});

test("cards: PNG with chara / ccv3 / iTXt chunks", () => {
  const png2 = pngWith([tEXt("chara", b64(JSON.stringify(v2)))]);
  assert.equal(readPngTextChunks(png2).chara.length > 10, true);
  assert.equal(parseCardFile(png2).name, "Seraphina");
  const v3 = { spec: "chara_card_v3", data: { ...v2.data, name: "Ñoña 🐉" } };
  const both = pngWith([tEXt("chara", b64(JSON.stringify(v2))), tEXt("ccv3", b64(JSON.stringify(v3)))]);
  const card = parseCardFile(both);
  assert.equal(card.spec, "v3");
  assert.equal(card.name, "Ñoña 🐉");
  const itxt = {
    type: "iTXt",
    data: new Uint8Array([...bytesOf("chara"), 0, 0, 0, 0, 0, ...bytesOf(b64(JSON.stringify(v2)))]),
  };
  assert.equal(parseCardFile(pngWith([itxt])).name, "Seraphina");
  assert.throws(() => parseCardFile(pngWith([tEXt("Comment", "hi")])), /no character card/);
  assert.equal(utf8Decode(base64ToBytes(b64("héllo ✓"))), "héllo ✓");
});

test("cards: conversion to an engine character and lorebook", () => {
  const card = parseCardJson(v2);
  // Race is always "human" (the description defines the species); gender only when obvious.
  assert.deepEqual(cardEngineTraits(card), { gender: "female", race: "human" });
  assert.deepEqual(cardEngineTraits({ ...card, description: "A mysterious traveller.", tags: [], personality: "" }), {
    gender: "male",
    race: "human",
  });
  const ch = cardToCharacter(card, "Ayla");
  assert.equal(ch.race, "human");
  assert.equal(ch.name, "Seraphina");
  assert.match(ch.biography, /Seraphina is a female elf healer who protects Ayla\./);
  assert.match(ch.biography, /Personality: Kind, brave\./);
  const huge = cardToCharacter({ ...card, description: "word ".repeat(1000) });
  assert.ok(huge.biography.length <= 2000);
  const lore = cardToLoreEntries(card, "Ayla");
  assert.deepEqual(lore.map((e) => e.title), ["Seraphina", "Eldergrove"]);
  assert.equal(lore[1].content, "Seraphina's home forest.");
  assert.equal(lore[1].relevance, 60);
  assert.equal(fillPlaceholders("<USER> and <BOT>", "B", ""), "you and B");
});

// --- saves -------------------------------------------------------------------------

test("saves: create, list, autosave, rename, load and delete", async () => {
  const storage = memorySaveStorage();
  const manager = new SaveManager(storage);
  const engine = { ...gameState(), apiKey: "secret" } as State;
  const snap = snapshotEngine({ ...engine, backends: { x: {} } } as unknown as State);
  assert.equal(snap.apiKey, "");
  assert.ok(!("backends" in snap));
  const a = await manager.create("Partida 1", { version: 1, engine: snap, extras: defaultExtras("es") });
  await new Promise((r) => setTimeout(r, 2));
  const b = await manager.create("Partida 2", { version: 1, engine: snapshotEngine(initialState), extras: defaultExtras("en") });
  assert.equal(a.locationName, "Camino del Norte");
  assert.equal((await manager.list())[0].id, b.id); // most recent first
  await manager.rename(a.id, "  Mi aventura ");
  await new Promise((r) => setTimeout(r, 2));
  await manager.save(a.id, { version: 1, engine: snap, extras: { ...defaultExtras("es"), turn: 7 } });
  const list = await manager.list();
  assert.equal(list[0].name, "Mi aventura");
  assert.equal(list[0].turn, 7);
  const loaded = await manager.load(a.id);
  assert.equal(loaded.engine.protagonist.name, "Ayla");
  assert.equal(loaded.extras.turn, 7);
  await manager.setCurrentId(a.id);
  await manager.remove(a.id);
  assert.equal((await manager.list()).length, 1);
  assert.equal(await manager.getCurrentId(), null);
  await assert.rejects(() => manager.load(a.id), /not found/);
  storage.map.set("slot_bad", JSON.stringify({ engine: { view: "nope" } }));
  await assert.rejects(() => manager.load("bad"), /damaged/);
});

// --- engine hooks --------------------------------------------------------------------

function sample(schema: Record<string, any>, n = 0): unknown {
  if (schema.const !== undefined) return schema.const;
  if (schema.enum) return schema.enum[n % schema.enum.length];
  switch (schema.type) {
    case "object":
      return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([k, v]) => [k, sample(v as any, n)]));
    case "array":
      return Array.from({ length: schema.minItems ?? 1 }, (_, i) => sample(schema.items, i));
    case "integer":
    case "number":
      return 50;
    default:
      return `Sample text ${n}`;
  }
}

test("engine hooks: prompt extras and Character Card protagonist", async () => {
  const prompts: string[] = [];
  const fetchImpl: FetchLike = async (_url, init) => {
    const body = JSON.parse(init.body ?? "{}");
    prompts.push(body.messages[1].content);
    let content: string;
    if (body.response_format?.type === "json_schema") {
      const schema = body.response_format.json_schema.schema;
      content = JSON.stringify(sample(schema));
      if (JSON.stringify(schema).includes('"yes"')) content = JSON.stringify({ value: "yes" });
    } else {
      content = "**Sample text 0** waves.";
    }
    const sse = `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`;
    return { ok: true, status: 200, text: async () => sse, body: null };
  };
  const backend = new OpenAICompatibleBackend(
    () => ({
      baseUrl: "http://fake/v1",
      apiKey: "",
      model: "t",
      structuredMode: "json_schema",
      tokenLimitParam: "max_tokens",
      maxTokens: 256,
      narrationParams: {},
      generationParams: {},
    }),
    fetchImpl,
  );
  const card = parseCardJson(v2);
  setEngineHooks({
    getPromptExtras: (_state, promptText) => `MEMORY_MARKER ${promptText.includes("Wave back") ? "ACTION_SEEN" : ""}`,
    getProtagonistOverride: () => cardToCharacter(card),
  });
  getState().set({ ...initialState, backends: { t: backend }, activeBackend: "t", view: "character" });
  await next(); // world (+ protagonist from the card, no request)
  assert.equal(getState().protagonist.name, "Seraphina");
  assert.equal(prompts.length, 1, "only the world was generated");
  await next(); // scenario -> chat
  await next("Wave back");
  const narration = prompts.find((p) => p.includes("Wave back"));
  assert.ok(narration?.includes("MEMORY_MARKER ACTION_SEEN"));
  assert.ok(narratePrompt(getState()).user.includes("MEMORY_MARKER"));

  // Consolidation through the real backend + schema.
  const result = await backend.getObject(
    buildConsolidationPrompt(getState(), defaultExtras("en"), DEFAULT_MEMORY_SETTINGS, "en"),
    ConsolidationSchema,
  );
  const out = applyConsolidation({ ...defaultExtras("en"), turn: 3 }, result, DEFAULT_MEMORY_SETTINGS, "en", {
    eventIndex: getState().events.length,
    protagonistName: "Seraphina",
  });
  assert.ok(out.memory.macro.some((c) => c.name === "Sample text 0" && c.origin === "model"));
  assert.equal(out.lorebook.length, 1);
  setEngineHooks({});
  assert.ok(!narratePrompt(getState()).user.includes("MEMORY_MARKER"));
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log(`ok   ${name}`);
    } catch (e) {
      failed++;
      console.error(`FAIL ${name}\n`, e);
    }
  }
  console.log(failed ? `${failed} test(s) failed` : `All ${tests.length} Phase 2 tests passed.`);
  process.exit(failed ? 1 : 0);
})();
