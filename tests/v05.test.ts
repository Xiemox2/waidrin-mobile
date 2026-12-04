// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit tests for v0.5 (Phase 4): advanced World Info, vector memory (RAG), game tools,
// Visual Novel helpers, Character Card editor/export and LAN sync protocol.
// Run with: npm run test:unit

import assert from "node:assert/strict";
import { initialState, narratePrompt, setEngineHooks, type State } from "@waidrin/engine";
import { keywordSearchEvents, runBuiltinTool, searchLorebook, cleanResearchNotes } from "../src/chat/builtinTools";
import { strFromU8, strToU8 } from "fflate";
import { exportGameZip, importGameZip } from "../src/game/archive";
import { cardFileName, cardToV2, cardToV3, crc32, writeCardPng } from "../src/game/cardExport";
import { cardToLoreEntries, isPng, parseCardFile, parseCardJson, readPngTextChunks } from "../src/game/cards";
import { newEntry } from "../src/game/lorebook";
import { buildInjection, defaultExtras } from "../src/game/memory";
import { snapshotEngine } from "../src/game/saves";
import type { GameExtrasData, LoreEntry } from "../src/game/types";
import { DEFAULT_MEMORY_SETTINGS } from "../src/game/types";
import { activateLore, entryHits, keyHits, parseWorldInfo, toCharacterBookEntry, toSillyTavernWorldInfo } from "../src/game/worldInfo";
import { DEFAULT_RAG_SETTINGS, emptyVectorStore } from "../src/rag/types";
import { constantTimeEqual, HttpError, httpResponse, isPrivateAddress, Pairing, parseHttpRequest, planSync, requestSize } from "../src/sync/protocol";
import { buildVnPages, classifyEmotion, pickExpression } from "../src/vn/emotion";
import { expressionOf, parseSpritePack, spriteKey } from "../src/vn/sprites";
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


// --- Visual Novel -----------------------------------------------------------------------------

test("vn: emotion classifier (es/en), expression fallbacks, pages with speakers", () => {
  assert.equal(classifyEmotion("She smiles and laughs happily."), "joy");
  assert.equal(classifyEmotion("Borin frunce el ceño, enojado, y grita."), "anger");
  assert.equal(classifyEmotion("Las lágrimas caen; llora en silencio."), "sadness");
  assert.equal(classifyEmotion("The door is wooden."), "neutral");
  assert.equal(pickExpression(["Joy", "neutral"], "amusement"), "Joy");
  assert.equal(pickExpression(["neutral", "anger"], "love"), "neutral");
  assert.equal(pickExpression(["happy"], "fear"), "happy");
  assert.equal(pickExpression([], "joy"), null);
  const text = "**Borin** smiles. \"Welcome, traveler!\"\n\nThe fire crackles in the corner of the old tavern, and rain taps on the windows while you wait for your ale to arrive at the table.\n\n\"More ale?\" he asks.";
  const pages = buildVnPages(text, ["Borin Ironfist", "Ayla"], 80);
  assert.equal(pages[0].speaker, "Borin Ironfist", "a bold first name matches the full name");
  const pages2 = buildVnPages(text, ["Borin", "Ayla"], 80);
  assert.equal(pages2[0].speaker, "Borin");
  assert.equal(pages2[0].emotion, "joy");
  assert.ok(!pages2[0].text.includes("**"));
  assert.equal(pages2.length, 3, "one page per paragraph when it fits (a single long sentence is not cut)");
  const long = buildVnPages("One two three four five six seven. Eight nine ten eleven twelve. Thirteen fourteen fifteen sixteen.", [], 80);
  assert.equal(long.length, 2, "long paragraphs are split at sentence ends");
  assert.equal(pages2[pages2.length - 1].speaker, "Borin", "dialogue continues with the last speaker");
});

test("vn: sprite packs (folders per character, flat packs, junk files)", () => {
  const nested = parseSpritePack(["pack/Alice/joy.png", "pack/Alice/Anger-2.PNG", "pack/Bob/neutral.webp", "__MACOSX/pack/Alice/._joy.png", "pack/readme.txt"], "x");
  assert.deepEqual(Object.keys(nested).sort(), ["Alice", "Bob"]);
  assert.deepEqual(Object.keys(nested.Alice).sort(), ["anger", "joy"]);
  assert.equal(nested.Bob.neutral, "pack/Bob/neutral.webp");
  const flat = parseSpritePack(["joy.png", "sadness.png"], "Seraphina");
  assert.deepEqual(Object.keys(flat), ["Seraphina"]);
  const one = parseSpritePack(["Alice/joy.png"], "x");
  assert.deepEqual(Object.keys(one), ["Alice"]);
  assert.equal(expressionOf("Surprise_1.jpg"), "surprise");
  assert.equal(spriteKey("Élodie  Brun"), "elodie_brun");
});

// --- Character Card editor / export -----------------------------------------------------------

test("cards: V2 / V3 JSON and PNG export round trip through the importer", () => {
  const card = {
    ...parseCardJson({ spec: "chara_card_v2", data: { name: "Seraphina", description: "A guardian", personality: "kind", scenario: "forest", first_mes: "Hello", mes_example: "<START>", alternate_greetings: ["Hi", "Hey"], system_prompt: "sys", post_history_instructions: "post", creator_notes: "notes", character_version: "2", tags: ["fantasy"], creator: "me", extensions: { talkativeness: "0.5" } } }),
    book: [{ name: "Glade", keys: ["glade"], content: "Her home.", enabled: true, constant: false, priority: 60, wi: { secondaryKeys: ["night"], selectiveLogic: "andAll" as const, position: "end" as const, sticky: 2 } }],
  };
  const v2 = parseCardJson(JSON.parse(JSON.stringify(cardToV2(card))));
  const v3 = parseCardJson(JSON.parse(JSON.stringify(cardToV3(card))));
  assert.equal(v3.spec, "v3");
  for (const c of [v2, v3]) {
    assert.equal(c.name, "Seraphina");
    assert.equal(c.mesExample, "<START>");
    assert.deepEqual(c.alternateGreetings, ["Hi", "Hey"]);
    assert.equal(c.systemPrompt, "sys");
    assert.equal(c.postHistoryInstructions, "post");
    assert.equal(c.creatorNotes, "notes");
    assert.equal(c.characterVersion, "2");
    assert.deepEqual(c.extensions, { talkativeness: "0.5" });
    assert.deepEqual(c.book[0].keys, ["glade"]);
    assert.deepEqual(c.book[0].wi?.secondaryKeys, ["night"]);
    assert.equal(c.book[0].wi?.selectiveLogic, "andAll");
    assert.equal(c.book[0].wi?.position, "end");
    assert.equal(c.book[0].wi?.sticky, 2);
  }
  const lore = cardToLoreEntries(v2).find((e) => e.title === "Glade");
  assert.equal(lore?.position, "end");
  assert.deepEqual(lore?.secondaryKeys, ["night"]);

  const png = writeCardPng(card, null);
  assert.ok(isPng(png));
  const chunks = readPngTextChunks(png);
  assert.ok(chunks.chara && chunks.ccv3);
  const back = parseCardFile(png);
  assert.equal(back.spec, "v3", "ccv3 is preferred");
  assert.equal(back.name, "Seraphina");
  // Re-exporting into the exported PNG replaces the old chunks instead of adding more.
  const again = writeCardPng({ ...card, name: "Sera" }, png);
  assert.equal(parseCardFile(again).name, "Sera");
  assert.equal((new TextDecoder("latin1").decode(again).match(/tEXtchara/g) ?? []).length, 1);
  assert.equal(crc32(strToU8("IEND")), 0xae426082);
  assert.equal(cardFileName({ ...card, name: "Ñandú / test" }, "png"), "Ñandú_test.png");
});

// --- LAN sync protocol ------------------------------------------------------------------------

test("sync: HTTP parsing in pieces, limits, responses", () => {
  const body = strToU8(JSON.stringify({ code: "123456" }));
  const head = strToU8(`POST /pair?x=a%20b HTTP/1.1\r\nHost: 192.168.1.2\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n`);
  const whole = new Uint8Array(head.length + body.length);
  whole.set(head);
  whole.set(body, head.length);
  assert.equal(parseHttpRequest(whole.subarray(0, 10)), null);
  assert.equal(parseHttpRequest(whole.subarray(0, head.length + 3)), null, "body not complete yet");
  assert.equal(requestSize(whole.subarray(0, head.length)), whole.length);
  const req = parseHttpRequest(whole);
  assert.equal(req?.method, "POST");
  assert.equal(req?.path, "/pair");
  assert.equal(req?.query.x, "a b");
  assert.equal(req?.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(strFromU8(req?.body ?? new Uint8Array())), { code: "123456" });
  assert.throws(() => parseHttpRequest(strToU8("GARBAGE\r\n\r\n")), (e: HttpError) => e.status === 400);
  assert.throws(() => parseHttpRequest(strToU8("PUT /x HTTP/1.1\r\nContent-Length: 999999999999\r\n\r\n")), (e: HttpError) => e.status === 413);
  assert.throws(() => parseHttpRequest(strToU8("PUT /x HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n")), (e: HttpError) => e.status === 411);
  const res = strFromU8(httpResponse(200, { ok: true }));
  assert.match(res, /^HTTP\/1\.1 200 OK\r\n/);
  assert.match(res, /Content-Length: 11\r\n/);
  assert.ok(res.endsWith('{"ok":true}'));
});

test("sync: pairing code, tokens, lockout; local network only", () => {
  let n = 0;
  const random = (k: number) => Uint8Array.from({ length: k }, () => (n++ * 37) & 0xff);
  const p = new Pairing(random, "482913");
  assert.throws(() => p.check("Bearer nope"), (e: HttpError) => e.status === 401);
  const token = p.pair("482913", "Phone B", 0);
  assert.equal(token.length, 48);
  assert.equal(p.check(`Bearer ${token}`), "Phone B");
  for (let i = 0; i < 5; i++) assert.throws(() => p.pair("000000", "x", 1000), (e: HttpError) => e.status === 401);
  assert.throws(() => p.pair("482913", "x", 2000), (e: HttpError) => e.status === 429, "locked even with the right code");
  assert.ok(p.pair("482913", "x", 2000 + 5 * 60_000));
  assert.match(new Pairing(random).code, /^\d{6}$/);
  assert.ok(constantTimeEqual("abc", "abc"));
  assert.ok(!constantTimeEqual("abc", "abd"));
  assert.ok(!constantTimeEqual("abc", "abcd"));
  for (const ip of ["192.168.1.20", "10.0.0.5", "172.20.1.1", "127.0.0.1", "::ffff:192.168.0.3", "fe80::1", "fd12::3", "::1"]) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ["8.8.8.8", "172.32.0.1", "2001:db8::1", "", undefined, "example.com"]) assert.ok(!isPrivateAddress(ip), String(ip));
});

test("sync: plan push / pull / conflict / skip from the last sync", () => {
  const local = [
    { id: "a", name: "A", updatedAt: 10 },
    { id: "b", name: "B", updatedAt: 50 },
    { id: "c", name: "C", updatedAt: 30 },
    { id: "d", name: "D", updatedAt: 40 },
    { id: "e", name: "E", updatedAt: 5 },
  ];
  const remote = [
    { id: "b", name: "B", updatedAt: 20 },
    { id: "c", name: "C", updatedAt: 60 },
    { id: "d", name: "D", updatedAt: 70 },
    { id: "e", name: "E", updatedAt: 9 },
    { id: "f", name: "F", updatedAt: 1 },
  ];
  const records = { b: { local: 40, remote: 20 }, c: { local: 30, remote: 25 }, d: { local: 35, remote: 65 }, e: { local: 5, remote: 9 } };
  const plan = Object.fromEntries(planSync(local, remote, records).map((p) => [p.id, p.action]));
  assert.deepEqual(plan, { a: "push", b: "push", c: "pull", d: "conflict", e: "skip", f: "pull" });
  assert.equal(planSync(local, remote, records)[0].action, "conflict", "conflicts first");
  assert.equal(planSync([{ id: "x", name: "X", updatedAt: 1 }], [{ id: "x", name: "X", updatedAt: 2 }], {})[0].action, "conflict", "never synced and different");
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
