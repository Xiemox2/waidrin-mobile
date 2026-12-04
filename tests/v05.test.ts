// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit tests for v0.5 (Phase 4): advanced World Info, vector memory (RAG), game tools,
// Visual Novel helpers, Character Card editor/export and LAN sync protocol.
// Run with: npm run test:unit

import assert from "node:assert/strict";
import { initialState, narratePrompt, setEngineHooks, type State } from "@waidrin/engine";
import { keywordSearchEvents, runBuiltinTool, searchLorebook, cleanResearchNotes } from "../src/chat/builtinTools";
import { exportGameZip, importGameZip } from "../src/game/archive";
import { newEntry } from "../src/game/lorebook";
import { buildInjection, defaultExtras } from "../src/game/memory";
import { snapshotEngine } from "../src/game/saves";
import type { GameExtrasData, LoreEntry } from "../src/game/types";
import { DEFAULT_MEMORY_SETTINGS } from "../src/game/types";
import { activateLore, entryHits, keyHits, parseWorldInfo, toCharacterBookEntry, toSillyTavernWorldInfo } from "../src/game/worldInfo";
import { DEFAULT_RAG_SETTINGS, emptyVectorStore } from "../src/rag/types";
import { applyIndex, chunkStory, cosine, decodeVector, encodeVector, gameDrafts, planIndex, prefixesFor, search } from "../src/rag/vectors";

const tests: [string, () => void | Promise<void>][] = [];
const test = (name: string, fn: () => void | Promise<void>) => tests.push([name, fn]);

const lore = (title: string, extra: Partial<LoreEntry> = {}): LoreEntry =>
  newEntry({ title, keywords: [title.toLowerCase()], content: `${title} info.`, ...extra });
const ids = (r: { active: { entry: LoreEntry }[] }) => r.active.map((a) => a.entry.title).sort();

// --- World Info -------------------------------------------------------------------------------

test("world info: regex keys and secondary key logic", () => {
  assert.equal(keyHits("/dra(g|k)on/i", "A DRAKON flies", "a drakon flies"), 1);
  assert.equal(keyHits("/[bad", "x", "x"), 0, "invalid regex never throws");
  const e = lore("Sword", { keywords: ["sword"], secondaryKeys: ["fire", "flame"] });
  assert.equal(entryHits({ ...e, selectiveLogic: "andAny" }, "the sword of fire"), 1);
  assert.equal(entryHits({ ...e, selectiveLogic: "andAny" }, "the sword"), 0);
  assert.equal(entryHits({ ...e, selectiveLogic: "andAll" }, "sword fire"), 0);
  assert.equal(entryHits({ ...e, selectiveLogic: "andAll" }, "sword fire flame"), 1);
  assert.equal(entryHits({ ...e, selectiveLogic: "notAny" }, "sword fire"), 0);
  assert.equal(entryHits({ ...e, selectiveLogic: "notAny" }, "sword ice"), 1);
  assert.equal(entryHits({ ...e, selectiveLogic: "notAll" }, "sword fire"), 1);
  assert.equal(entryHits({ ...e, selectiveLogic: "notAll" }, "sword fire flame"), 0);
});

test("world info: recursion with a depth limit, excludeRecursion / preventRecursion", () => {
  const a = lore("Castle", { content: "The castle belongs to the king." });
  const b = lore("King", { content: "The king has a crown." });
  const c = lore("Crown", { content: "Made of gold." });
  const scan = "We reach the castle";
  assert.deepEqual(ids(activateLore([a, b, c], scan, { turn: 1, recursionDepth: 0 })), ["Castle"]);
  assert.deepEqual(ids(activateLore([a, b, c], scan, { turn: 1, recursionDepth: 1 })), ["Castle", "King"]);
  const r = activateLore([a, b, c], scan, { turn: 1, recursionDepth: 2 });
  assert.deepEqual(ids(r), ["Castle", "Crown", "King"]);
  assert.equal(r.active.find((x) => x.entry.title === "Crown")?.depth, 2);
  assert.deepEqual(ids(activateLore([a, { ...b, excludeRecursion: true }, c], scan, { turn: 1, recursionDepth: 3 })), ["Castle"]);
  assert.deepEqual(ids(activateLore([{ ...a, preventRecursion: true }, b, c], scan, { turn: 1, recursionDepth: 3 })), ["Castle"]);
});

test("world info: probability is seeded per turn; groups keep one entry", () => {
  const p = lore("Ghost", { probability: 50 });
  const yes = activateLore([p], "a ghost", { turn: 3, random: () => 0.2 });
  const no = activateLore([p], "a ghost", { turn: 3, random: () => 0.8 });
  assert.equal(yes.active.length, 1);
  assert.equal(no.active.length, 0);
  const first = ids(activateLore([p], "a ghost", { turn: 7 }));
  assert.deepEqual(ids(activateLore([p], "a ghost", { turn: 7 })), first, "same turn, same roll");
  const g1 = lore("Rain", { group: "weather", groupWeight: 100 });
  const g2 = lore("Snow", { group: "weather", groupWeight: 0 });
  const r = activateLore([g1, g2], "rain and snow", { turn: 1 });
  assert.deepEqual(ids(r), ["Rain"]);
});

test("world info: sticky and cooldown timers", () => {
  const e = lore("Curse", { sticky: 2, cooldown: 2 });
  let timers = activateLore([e], "the curse", { turn: 1 }).timers;
  assert.deepEqual(timers[e.id], { lastTurn: 1, stickyUntil: 3, cooldownUntil: 6 });
  // Sticky: active without the keyword on turns 2-3.
  assert.equal(activateLore([e], "nothing", { turn: 2, timers }).active[0]?.depth, -2);
  assert.equal(activateLore([e], "nothing", { turn: 3, timers }).active.length, 1);
  // Cooldown: blocked on turns 4-5 even with the keyword, back on turn 6.
  assert.equal(activateLore([e], "the curse", { turn: 4, timers }).active.length, 0);
  assert.equal(activateLore([e], "the curse", { turn: 5, timers }).active.length, 0);
  const again = activateLore([e], "the curse", { turn: 6, timers });
  assert.equal(again.active.length, 1);
  timers = again.timers;
  assert.equal(timers[e.id].lastTurn, 6);
  // Several prompts in the same turn agree.
  assert.equal(activateLore([e], "nothing", { turn: 6, timers }).active.length, 1);
});

test("world info: positions in the injection, end lore goes to the engine suffix hook", () => {
  const extras: GameExtrasData = {
    ...defaultExtras("en"),
    lorebook: [lore("Elves", { position: "before" }), lore("Orcs"), lore("Oath", { position: "end", constant: true })],
  };
  const inj = buildInjection(extras, DEFAULT_MEMORY_SETTINGS, 8192, "elves and orcs", { ragText: "- Long ago, a dragon." });
  assert.ok(inj.text.indexOf("Elves info") < inj.text.indexOf("Orcs info"));
  assert.ok(inj.text.indexOf("Background lore") < inj.text.indexOf("Earlier moments"));
  assert.ok(!inj.text.includes("Oath info"));
  assert.match(inj.endText, /Keep in mind:\n\n\[Oath\] Oath/);
  assert.ok(inj.ragTokens > 0);
  setEngineHooks({ getPromptSuffix: () => inj.endText });
  try {
    const state = snapshotEngine({ ...initialState, view: "chat", inputLength: 8192, protagonist: { ...initialState.protagonist, name: "Ayla" } } as State);
    const prompt = narratePrompt(state as State, "Look").user;
    assert.match(prompt, /Keep in mind:\n\n\[Oath\] Oath/);
    assert.ok(prompt.trimEnd().endsWith("Oath info."), "suffix is at the very end");
  } finally {
    setEngineHooks({});
  }
});

test("world info: SillyTavern import / export round trip keeps advanced fields", () => {
  const st = {
    entries: {
      0: { uid: 0, key: ["dragon", "/wyrm/i"], keysecondary: ["fire"], selectiveLogic: 3, comment: "Dragon", content: "Big.", order: 80, position: 4, probability: 40, useProbability: true, group: "beasts", groupWeight: 30, sticky: 2, cooldown: 1, excludeRecursion: true, disable: false },
      1: { uid: 1, key: ["x"], comment: "Off", content: "Hidden.", disable: true, position: 0, constant: true },
      2: { uid: 2, key: ["y"], comment: "Empty", content: "" },
    },
  };
  const [d, off] = parseWorldInfo(JSON.stringify(st));
  assert.equal(parseWorldInfo(st).length, 2, "empty entries skipped");
  assert.deepEqual(d.keywords, ["dragon", "/wyrm/i"]);
  assert.deepEqual(d.secondaryKeys, ["fire"]);
  assert.equal(d.selectiveLogic, "andAll");
  assert.equal(d.position, "end");
  assert.equal(d.probability, 40);
  assert.equal(d.group, "beasts");
  assert.equal(d.groupWeight, 30);
  assert.equal(d.sticky, 2);
  assert.equal(d.cooldown, 1);
  assert.equal(d.excludeRecursion, true);
  assert.equal(off.enabled, false);
  assert.equal(off.constant, true);
  assert.equal(off.position, "before");
  const back = parseWorldInfo(toSillyTavernWorldInfo([d, off]));
  for (const k of ["keywords", "secondaryKeys", "selectiveLogic", "position", "probability", "group", "groupWeight", "sticky", "cooldown", "excludeRecursion", "enabled", "title", "content"] as const) {
    assert.deepEqual(back[0][k], d[k], k);
  }
  const book = parseWorldInfo({ data: { character_book: { entries: [toCharacterBookEntry(d, 0)] } } });
  assert.equal(book[0].position, "end");
  assert.equal(book[0].selectiveLogic, "andAll");
});

// --- Vector memory ----------------------------------------------------------------------------

const events: State["events"] = [
  { type: "location_change", locationIndex: 0, presentCharacterIndices: [] },
  { type: "narration", text: "**Borin** pours ale.", locationIndex: 0, referencedCharacterIndices: [] },
  { type: "action", action: "Ask about the map" },
  { type: "narration", text: "Borin gives you a map.", locationIndex: 0, referencedCharacterIndices: [] },
  { type: "location_change", locationIndex: 1, presentCharacterIndices: [] },
  { type: "narration", text: "Wind howls.", locationIndex: 1, referencedCharacterIndices: [] },
];
const names = { protagonist: "Ayla", locations: ["Tavern", "Road"] };

test("rag: vectors encode/decode, cosine, story chunking", () => {
  const v = [0.5, -1, 2.25];
  assert.deepEqual([...decodeVector(encodeVector(v))], v);
  assert.ok(Math.abs(cosine([1, 0], [1, 0]) - 1) < 1e-6);
  assert.ok(Math.abs(cosine([1, 0], [0, 1])) < 1e-6);
  const chunks = chunkStory(events, names);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].id, "s1");
  assert.match(chunks[0].text, /^\[Tavern\] Borin pours ale\. Ayla: Ask about the map\. Borin gives you a map\./);
  assert.equal(chunks[0].eventEnd, 3);
  assert.match(chunks[1].text, /^\[Road\] Wind howls/);
  const small = chunkStory(events, names, 8);
  assert.ok(small.length > 2, "long scenes are cut");
});

test("rag: incremental index plan, model change re-embeds everything", () => {
  const extras = { ...defaultExtras("en"), lorebook: [lore("Map")] };
  const drafts = gameDrafts(events, names, extras, DEFAULT_RAG_SETTINGS);
  assert.equal(drafts.filter((d) => d.source === "lore").length, 1);
  const p1 = planIndex(emptyVectorStore(), drafts, "m1");
  assert.equal(p1.embed.length, drafts.length);
  const s1 = applyIndex(emptyVectorStore(), p1, p1.embed.map((_, i) => [i + 1, 1]), "m1");
  assert.equal(s1.dims, 2);
  const more: State["events"] = [...events, { type: "action", action: "Walk north" }];
  const p2 = planIndex(s1, gameDrafts(more, names, extras, DEFAULT_RAG_SETTINGS), "m1");
  assert.deepEqual(p2.embed.map((d) => d.id), ["s5"], "only the changed last chunk");
  assert.equal(p2.dropped.length, 0);
  const p3 = planIndex(s1, drafts.slice(0, 1), "m1");
  assert.equal(p3.dropped.length, drafts.length - 1);
  const p4 = planIndex(s1, drafts, "m2");
  assert.equal(p4.embed.length, drafts.length);
  assert.throws(() => applyIndex(s1, p2, [], "m1"), /mismatch/);
});

test("rag: search skips recent events, respects topK / minScore / budget, chronological", () => {
  const store = applyIndex(
    emptyVectorStore(),
    planIndex(emptyVectorStore(), chunkStory(events, names), "m"),
    [
      [1, 0],
      [0.9, 0.1],
    ],
    "m",
  );
  const all = search(store, [1, 0], { topK: 5, minScore: 0.1, budget: 500 });
  assert.equal(all.hits.length, 2);
  assert.ok(all.text.indexOf("Tavern") < all.text.indexOf("Road"));
  assert.equal(search(store, [1, 0], { topK: 5, minScore: 0.1, budget: 500, skipFromEvent: 4 }).hits.length, 1);
  assert.equal(search(store, [1, 0], { topK: 1, minScore: 0.1, budget: 500 }).hits.length, 1);
  assert.equal(search(store, [0, 1], { topK: 5, minScore: 0.5, budget: 500 }).hits.length, 0);
  assert.equal(search(store, [1, 0], { topK: 5, minScore: 0, budget: 5 }).hits.length, 0);
  assert.deepEqual(prefixesFor(DEFAULT_RAG_SETTINGS, "multilingual-e5-small-Q8_0.gguf"), { query: "query: ", doc: "passage: " });
  assert.deepEqual(prefixesFor(DEFAULT_RAG_SETTINGS, "nomic-embed-text"), { query: "search_query: ", doc: "search_document: " });
  assert.deepEqual(prefixesFor({ ...DEFAULT_RAG_SETTINGS, prefixMode: "none" }, "nomic"), { query: "", doc: "" });
});

test("rag: vectors.json travels in the game ZIP", () => {
  const store = applyIndex(emptyVectorStore(), planIndex(emptyVectorStore(), chunkStory(events, names), "m"), [[1, 2], [3, 4]], "m");
  const engine = snapshotEngine({ ...initialState, view: "chat", events } as State);
  const meta = { id: "g", name: "G", createdAt: 1, updatedAt: 1 };
  const zip = exportGameZip({ meta, data: { version: 1, engine, extras: defaultExtras("en") }, images: [], appVersion: "t", vectorStore: store });
  const back = importGameZip(zip);
  assert.equal(back.vectorStore?.chunks.length, 2);
  assert.deepEqual([...decodeVector(back.vectorStore?.chunks[1].vector ?? "")], [3, 4]);
  assert.equal(importGameZip(zip, { branches: true, images: true, vectors: false }).vectorStore, null);
  const none = exportGameZip({ meta, data: { version: 1, engine, extras: defaultExtras("en") }, images: [], appVersion: "t" });
  assert.equal(importGameZip(none).vectorStore?.chunks.length ?? 0, 0);
});

// --- Game tools -------------------------------------------------------------------------------

test("tools: lorebook lookup, keyword fallback over the story, research notes", async () => {
  const book = [lore("Borin", { content: "A dwarf innkeeper." }), lore("Map", { content: "Shows the north." }), lore("Off", { enabled: false })];
  assert.match(searchLorebook(book, "who is borin?"), /^\[Borin\] A dwarf/);
  assert.equal(searchLorebook(book, "zz"), "No matching lorebook entries.");
  assert.match(keywordSearchEvents(events, "the map"), /map/);
  assert.equal(keywordSearchEvents(events, "dragon"), "Nothing found.");
  const ctx = { lorebook: book, events, searchMemory: async () => "" };
  assert.match(await runBuiltinTool("search_story_memory", { query: "map" }, ctx), /map/, "falls back when RAG finds nothing");
  assert.equal(await runBuiltinTool("search_story_memory", { query: "map" }, { ...ctx, searchMemory: async () => "- from rag" }), "- from rag");
  await assert.rejects(runBuiltinTool("nope", {}, ctx));
  assert.equal(cleanResearchNotes(" None. "), "");
  assert.equal(cleanResearchNotes("Borin owes Ayla a favor."), "Borin owes Ayla a favor.");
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
