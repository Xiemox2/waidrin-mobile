// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit tests for v0.6 (Phase 5): Director Mode, smart memory compression, backups, lorebook
// editor helpers, image server discovery, advanced agent, plugins, LAN multiplayer and themes.
// Run with: npm run test:unit

import assert from "node:assert/strict";
import test from "node:test";
import { initialState, type State } from "@waidrin/engine";
import { AGENT_TOOLS, agentPlusPrompt, applyTaskTool, delegationResult, formatTasks } from "../src/chat/agentPlus";
import { exportGameZip, importGameZip } from "../src/game/archive";
import { backupDue, backupFileName, backupsToDelete, nameFromDocumentUri } from "../src/game/backup";
import { applyCompression, buildCompressionPrompt, compressionNeeded, dedupeMemory, dedupeText, nameRetention } from "../src/game/compression";
import {
  applyDirectorPlan,
  buildDirectorPrompt,
  DEFAULT_DIRECTOR_SETTINGS,
  directorDue,
  directorInjection,
  emptyDirector,
  isMajorEvent,
  planToText,
  stripDirectorLeak,
} from "../src/game/director";
import { bulkEdit, duplicateEntry, filterLore, mergeEntries, previewActivation } from "../src/game/loreTools";
import { newEntry } from "../src/game/lorebook";
import { defaultExtras } from "../src/game/memory";
import { snapshotEngine } from "../src/game/saves";
import { discoverImageServers, subnetHosts } from "../src/images/discovery";
import { actionForNarration, advanceMp, closedMp, currentPlayer, HOST_ID, joinMp, leaveMp, MpError, openMp, submitMp, viewFor } from "../src/multiplayer/session";
import { availableCommands, expandCommand, fillTemplate, installPlugin, parsePlugin, pluginActive, pluginPromptText } from "../src/plugins/manifest";
import { EXAMPLE_PLUGIN } from "../src/plugins/example";
import { isHexColor, PALETTES, paletteFor } from "../src/theme";

const S = DEFAULT_DIRECTOR_SETTINGS;
const story = (over: Partial<State> = {}) =>
  ({
    ...initialState,
    view: "chat",
    world: { name: "Eldoria", description: "A misty land." },
    protagonist: { ...initialState.protagonist, name: "Ayla", biography: "A ranger." },
    locations: [{ name: "Inn", type: "tavern", description: "" }],
    characters: [],
    events: [],
    ...over,
  }) as unknown as State;

// --- Director Mode -----------------------------------------------------------------------------

test("director: due at the start, every N turns and at turning points; never when off", () => {
  const st = story();
  assert.equal(directorDue(undefined, st, 1, S), "start");
  assert.equal(directorDue(emptyDirector(), st, 1, S), "start");
  const d = { ...emptyDirector(), plan: "Arcs:\n- x", updatedTurn: 3, locationCount: 1, characterCount: 0, eventCount: 0 };
  assert.equal(directorDue(d, st, 4, S), null);
  assert.equal(directorDue(d, st, 3 + S.every, S), "interval");
  assert.equal(directorDue(d, story({ locations: [...st.locations, { name: "Road" }] } as Partial<State>), 4, S), "location");
  assert.equal(directorDue(d, story({ characters: [{ name: "Borin" }] } as Partial<State>), 4, S), "character");
  const major = story({ events: [{ type: "narration", text: "Borin dies in the ambush; the traitor reveals the secret." }] } as Partial<State>);
  assert.equal(directorDue(d, major, 4, S), "event");
  assert.equal(directorDue(d, major, 4, { ...S, turningPoints: false }), null);
  assert.equal(directorDue(undefined, st, 1, { ...S, enabled: false }), null);
  assert.equal(isMajorEvent("You drink your ale."), false);
  assert.equal(isMajorEvent("El traidor asesina al rey y revela un secreto."), true);
});

test("director: prompt, plan within budget, injection only for an enabled plan, saved with the game", () => {
  const st = story({ characters: [{ name: "Borin", biography: "A dwarf." }] } as Partial<State>);
  const extras = defaultExtras("es");
  const prompt = buildDirectorPrompt(st, extras, 1000, "es");
  assert.match(prompt.user, /hidden director/);
  assert.match(prompt.user, /Borin/);
  assert.match(prompt.system, /Spanish/);
  const plan = { arcs: ["The war comes north"], tensions: ["Borin distrusts Ayla"], goals: ["Borin wants his map back"], nextBeats: ["A messenger arrives"], secrets: ["The map is fake"] };
  const text = planToText(plan, 1000);
  assert.match(text, /Arcs:\n- The war comes north/);
  assert.match(text, /Secrets:\n- The map is fake/);
  assert.ok(planToText({ ...plan, arcs: Array(5).fill("x".repeat(400)) }, 100).length <= 100 * 3 + 2, "budget respected");
  const next = applyDirectorPlan({ ...extras, turn: 7 }, plan, st, "interval", S, 123);
  assert.equal(next.director?.updatedTurn, 7);
  assert.equal(next.director?.characterCount, 1);
  const inj = directorInjection(next.director, S);
  assert.match(inj, /^<director-notes>/);
  assert.match(inj, /Never mention, quote or reveal/);
  assert.equal(directorInjection(next.director, { ...S, enabled: false }), "");
  assert.equal(directorInjection(emptyDirector(), S), "");
  // ZIP round trip (and so LAN sync, which sends the same ZIP).
  const zip = exportGameZip({ meta: { id: "g", name: "G", createdAt: 1, updatedAt: 1 }, data: { version: 1, engine: snapshotEngine({ ...initialState, view: "chat" } as State), extras: next }, images: [], appVersion: "t" });
  assert.equal(importGameZip(zip).data.extras.director?.plan, next.director?.plan);
});

test("director: anything leaked into a narration is removed", () => {
  assert.equal(stripDirectorLeak("You walk in."), "You walk in.");
  assert.equal(stripDirectorLeak("You walk in.\n\n<director-notes>\nArcs: x\n</director-notes>\n\nBorin nods."), "You walk in.\n\nBorin nods.");
  assert.equal(stripDirectorLeak("Start <director-notes> half written"), "Start");
  assert.equal(stripDirectorLeak("PRIVATE DIRECTOR NOTES — use them\nBorin smiles."), "Borin smiles.");
});

// --- Smart compression -----------------------------------------------------------------------------

test("compression: dedupe across layers, when it is needed, safe apply", () => {
  assert.equal(dedupeText("Borin owns the inn. Borin owns the inn! Ayla is a ranger."), "Borin owns the inn. Ayla is a ranger.");
  const mem = {
    immediate: "Ayla is at the inn with Borin.",
    recent: "Ayla is at the inn with Borin. They talk about the map of the north.",
    macro: [{ name: "People", content: "Borin is a dwarf innkeeper who owes Ayla money.", origin: "builtin" as const, createdTurn: 0 }],
  };
  const d = dedupeMemory(mem);
  assert.equal(d.recent, "They talk about the map of the north.");
  const s = { macroBudget: 100, recentBudget: 10 };
  assert.deepEqual(compressionNeeded(mem, s), { macro: false, recent: true });
  assert.match(buildCompressionPrompt(mem, { macro: true, recent: true }, s, "en").user, /Keep every key fact/);
  // Good result: shorter, keeps names → applied (+ key facts category).
  const good = applyCompression(mem, { recent: "Ayla and Borin discuss the north map.", keyFacts: ["Borin owes Ayla money"] }, { factsCategory: "Key facts", turn: 5 });
  assert.deepEqual(good.changed, ["recent"]);
  assert.equal(good.memory.recent, "Ayla and Borin discuss the north map.");
  assert.equal(good.memory.macro.find((c) => c.name === "Key facts")?.content, "- Borin owes Ayla money");
  // Unsafe results are rejected: loses names, or longer, or empty.
  const lost = applyCompression(mem, { recent: "They talk." , macro: [{ category: "people", content: "A dwarf." }] });
  assert.deepEqual(lost.changed, []);
  assert.equal(lost.memory.recent, mem.recent);
  assert.equal(applyCompression(mem, { recent: `${mem.recent} more more more` }).changed.length, 0);
  assert.equal(applyCompression(mem, { recent: "  " }).changed.length, 0);
  assert.equal(nameRetention("Borin and Ayla", "ayla"), 0.5);
});

// --- Backups --------------------------------------------------------------------------------------

test("backup: names, when it is due, rotation touches only our own files of that game", () => {
  const d = new Date(2026, 11, 4, 13, 5);
  assert.equal(backupFileName("My game!", d), "waidrin-backup-My_game-20261204-1305.zip");
  assert.equal(backupDue({ enabled: true, folderUri: "content://x", intervalHours: 24, lastAt: 0 }, 1e12), true);
  assert.equal(backupDue({ enabled: true, folderUri: "content://x", intervalHours: 24, lastAt: 1e12 - 3600_000 }, 1e12), false);
  assert.equal(backupDue({ enabled: true, folderUri: "", intervalHours: 1, lastAt: 0 }), false);
  assert.equal(backupDue({ enabled: false, folderUri: "content://x", intervalHours: 1, lastAt: 0 }), false);
  const base = "content://com.android.externalstorage.documents/tree/primary%3ABackups/document/primary%3ABackups%2F";
  const files = [
    "waidrin-backup-My_game-20261201-1000.zip",
    "waidrin-backup-My_game-20261203-1000.zip",
    "waidrin-backup-My_game-20261202-1000 (1).zip",
    "waidrin-backup-My_game-20261204-1305.zip",
    "waidrin-backup-Other-20260101-0000.zip",
    "my-notes.zip",
    "waidrin-My_game-2026-12-01.zip",
  ].map((n) => base + encodeURIComponent(n));
  assert.equal(nameFromDocumentUri(files[0]), "waidrin-backup-My_game-20261201-1000.zip");
  const del = backupsToDelete(files, "My game!", 2).map(nameFromDocumentUri);
  assert.deepEqual(del.sort(), ["waidrin-backup-My_game-20261201-1000.zip", "waidrin-backup-My_game-20261202-1000 (1).zip"]);
  assert.deepEqual(backupsToDelete(files, "Other", 5), []);
});

// --- Lorebook editor ---------------------------------------------------------------------------------

test("lorebook editor: filters, bulk edits, duplicate, merge and activation preview", () => {
  const a = newEntry({ title: "Borin", keywords: ["Borin"], content: "A dwarf innkeeper.\n\nOwes Ayla money.", relevance: 60 });
  const b = newEntry({ title: "Borin (old)", keywords: ["innkeeper"], content: "Owes Ayla money.\n\nLoves ale.", relevance: 80, constant: true, enabled: false });
  const c = newEntry({ title: "Map", keywords: ["map"], content: "Shows the north. Ask Borin.", source: "scene" });
  const list = [a, b, c];
  assert.deepEqual(filterLore(list, { text: "", filter: "disabled", source: "any" }).map((e) => e.title), ["Borin (old)"]);
  assert.deepEqual(filterLore(list, { text: "north", filter: "all", source: "any" }).map((e) => e.title), ["Map"]);
  assert.deepEqual(filterLore(list, { text: "", filter: "all", source: "scene" }).map((e) => e.title), ["Map"]);
  assert.deepEqual(filterLore(list, { text: "", filter: "active", source: "any" }, new Set([c.id])).map((e) => e.title), ["Map"]);
  const off = bulkEdit(list, new Set([a.id, c.id]), { kind: "disable" });
  assert.deepEqual(off.map((e) => e.enabled), [false, false, false]);
  assert.equal(bulkEdit(list, new Set([a.id]), { kind: "delete" }).length, 2);
  const dup = duplicateEntry(list, c.id, " (copia)");
  assert.equal(dup.entries.length, 4);
  assert.equal(dup.entries[3].title, "Map (copia)");
  assert.notEqual(dup.copy?.id, c.id);
  const m = mergeEntries(list, new Set([a.id, b.id]));
  assert.equal(m.entries.length, 2);
  assert.deepEqual(m.merged?.keywords, ["Borin", "innkeeper"]);
  assert.equal(m.merged?.content, "A dwarf innkeeper.\n\nOwes Ayla money.\n\nLoves ale.");
  assert.equal(m.merged?.relevance, 80);
  assert.equal(m.merged?.constant, true);
  assert.equal(mergeEntries(list, new Set([a.id])).merged, null);
  const prev = previewActivation(list, "I ask about the map", 2);
  assert.deepEqual(prev.map((x) => [x.entry.title, x.depth]).sort(), [["Borin", 1], ["Map", 0]], "map → Borin by recursion; disabled entries never");
});

// --- Image servers on the network ------------------------------------------------------------------

test("discovery: subnet hosts and finding Local Dream / Nightmare with a fake network", async () => {
  assert.equal(subnetHosts("192.168.1.20").length, 253);
  assert.ok(!subnetHosts("192.168.1.20").includes("192.168.1.20"));
  assert.deepEqual(subnetHosts("8.8.8.8"), []);
  assert.deepEqual(subnetHosts("nonsense"), []);
  const fakeFetch = async (url: string) => {
    if (url === "http://192.168.1.30:8081/health") return { ok: true, text: async () => "{}" };
    if (url === "http://192.168.1.40:8820/info") return { ok: true, text: async () => JSON.stringify({ app: "nightmare" }) };
    if (url === "http://192.168.1.41:8820/info") return { ok: true, text: async () => JSON.stringify({ app: "other" }) };
    throw new Error("refused");
  };
  const found = await discoverImageServers({ ip: "192.168.1.20", fetch: fakeFetch, timeoutMs: 50 });
  assert.deepEqual(found, [
    { backend: "localdream", url: "http://192.168.1.30:8081" },
    { backend: "nightmare", url: "http://192.168.1.40:8820" },
  ]);
});

// --- Advanced agent ------------------------------------------------------------------------------------

test("agent: persistent task memory, plans, and the helper result", () => {
  assert.deepEqual(AGENT_TOOLS.map((t) => t.name), ["task_memory", "make_plan", "delegate"]);
  let r = applyTaskTool([], "make_plan", { steps: ["Find the inn", "Ask Borin", ""] }, 1);
  assert.equal(r.tasks.length, 2);
  assert.match(r.result, /#1 \[ \] Find the inn/);
  r = applyTaskTool(r.tasks, "task_memory", { op: "done", id: 1, note: "found" }, 2);
  assert.equal(r.tasks[0].done, true);
  assert.equal(r.tasks[0].note, "found");
  r = applyTaskTool(r.tasks, "task_memory", { op: "add", text: "Pay the bill" }, 3);
  assert.equal(r.tasks[2].id, 3);
  assert.match(applyTaskTool(r.tasks, "task_memory", { op: "done", id: 99 }).result, /^ERROR/);
  assert.match(applyTaskTool(r.tasks, "task_memory", { op: "fly" }).result, /^ERROR/);
  r = applyTaskTool(r.tasks, "task_memory", { op: "remove", id: 2 });
  assert.equal(formatTasks(r.tasks), "#1 [x] Find the inn — found\n#3 [ ] Pay the bill");
  const prompt = agentPlusPrompt(r.tasks);
  assert.match(prompt, /make_plan/);
  assert.match(prompt, /#3 \[ \] Pay the bill/);
  assert.doesNotMatch(prompt, /Find the inn/, "only open tasks");
  assert.equal(delegationResult(""), "The helper agent returned no answer.");
  // The list never grows without bound.
  let many = { tasks: [] as typeof r.tasks, result: "" };
  for (let i = 0; i < 40; i++) many = applyTaskTool(many.tasks, "task_memory", { op: "add", text: `t${i}` });
  assert.equal(many.tasks.length, 30);
});

// --- Plugins --------------------------------------------------------------------------------------------

test("plugins: declarative only, imported disabled, active ones add prompt text and commands", () => {
  const p = parsePlugin(JSON.stringify(EXAMPLE_PLUGIN), 1);
  assert.equal(p.enabled, false);
  assert.equal(pluginActive(p), false);
  assert.throws(() => parsePlugin({ ...EXAMPLE_PLUGIN, code: "alert(1)" }), /no code/);
  assert.throws(() => parsePlugin({ ...EXAMPLE_PLUGIN, format: "x" }), /Not a Waidrin plugin/);
  assert.throws(() => parsePlugin("{nope"), /not valid JSON/);
  assert.throws(() => parsePlugin({ format: "waidrin-plugin", id: "e", name: "Empty" }), /adds nothing/);
  assert.equal(expandCommand([p], "/recap now", "game"), null, "disabled: nothing");
  assert.equal(pluginPromptText([p], "narration"), "");
  const on = { ...p, enabled: true, confirmedAt: 5 };
  assert.equal(pluginActive({ ...p, enabled: true }), false, "enabled without the warning does not count");
  assert.equal(expandCommand([on], "/recap please", "game", { world: "Eldoria" }), "I pause and think back over everything that has happened so far in Eldoria. please");
  assert.equal(expandCommand([on], "/recap", "chat"), null, "recap is game-only");
  assert.match(expandCommand([on], "/mood", "chat", { location: "the inn" }) ?? "", /mood and atmosphere of the inn/);
  assert.equal(expandCommand([on], "/unknown", "game"), null);
  assert.equal(expandCommand([on], "recap", "game"), null);
  assert.match(pluginPromptText([on], "narration"), /^\[Recap & mood\]\nNow and then/);
  assert.deepEqual(availableCommands([on], "chat").map((c) => c.command.name), ["mood"]);
  assert.equal(fillTemplate("{{world}} {{secret}} {{turn}}", { world: "W", turn: 3 }), "W {{secret}} 3");
  // Re-installing (an update) disables it again.
  assert.equal(installPlugin([on], { ...on })[0].enabled, false);
});

// --- LAN multiplayer -------------------------------------------------------------------------------------

test("multiplayer: join, turns, only the current player may act, leave", () => {
  assert.throws(() => joinMp(closedMp(), "dev1", "Ana"), MpError);
  let s = openMp("Host phone", 1);
  s = joinMp(s, "dev1", "Ana", 2);
  s = joinMp(s, "dev2", "Luis", 3);
  s = joinMp(s, "dev1", "Ana B", 4);
  assert.deepEqual(s.players.map((p) => p.name), ["Host phone", "Ana B", "Luis"]);
  assert.equal(currentPlayer(s)?.id, HOST_ID);
  assert.throws(() => submitMp(s, "dev1", "I attack"), /not your turn/);
  s = advanceMp(s);
  assert.equal(currentPlayer(s)?.name, "Ana B");
  assert.throws(() => submitMp(s, "dev9", "x"), /Join the game/);
  assert.throws(() => submitMp(s, "dev1", "   "), /Write an action/);
  s = submitMp(s, "dev1", "I  open the   door", 5);
  assert.equal(s.pending?.action, "I open the door");
  assert.throws(() => submitMp(s, "dev1", "again"), /already being narrated/);
  assert.equal(actionForNarration(s, s.pending as NonNullable<typeof s.pending>), "(Ana B) I open the door");
  const v = viewFor(s, "dev1", [{ kind: "narration", text: "The door creaks." }], { busy: false, eventCount: 3, world: "W", protagonist: "P" });
  assert.equal(v.yourTurn, false, "pending → not your turn any more");
  assert.equal(v.busy, true);
  s = advanceMp(s);
  assert.equal(currentPlayer(s)?.name, "Luis");
  assert.equal(s.pending, null);
  s = advanceMp(s);
  assert.equal(currentPlayer(s)?.id, HOST_ID);
  assert.equal(s.round, 2);
  s = advanceMp(advanceMp(s)); // Luis's turn
  s = leaveMp(s, "dev2");
  assert.equal(currentPlayer(s)?.id, HOST_ID, "turn wraps when the current player leaves");
  assert.equal(leaveMp(s, HOST_ID).players.length, 2, "the host cannot leave");
  for (let i = 0; i < 10; i++) {
    try {
      s = joinMp(s, `x${i}`, `P${i}`);
    } catch (e) {
      assert.equal((e as MpError).code, "full");
    }
  }
  assert.equal(s.players.length, 6);
});

// --- Themes -----------------------------------------------------------------------------------------------

test("themes: palettes and accent colours", () => {
  assert.equal(paletteFor({ theme: "light", accent: "" }).bg, PALETTES.light.bg);
  assert.equal(paletteFor({ theme: "dark", accent: "#123abc" }).gold, "#123abc");
  assert.equal(paletteFor({ theme: "dark", accent: "red" }).gold, PALETTES.dark.gold);
  assert.equal(isHexColor("#a1b2c3"), true);
  assert.equal(isHexColor("#abc"), false);
  // v0.7.0: + userBubble, aiBubble, onAccent
  for (const p of Object.values(PALETTES)) assert.equal(Object.keys(p).length, 14);
});
