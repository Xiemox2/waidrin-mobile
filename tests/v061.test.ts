// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit tests for v0.6.1: forced tool choice, direct tool commands and the 3D (VRM) avatar logic.
// Run with: npm run test:unit

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runAgentTurn } from "../src/chat/agent";
import {
  argsFromText,
  findToolForCommand,
  forcedJsonSchema,
  openAIToolChoice,
  parseToolCommand,
  toolCommandNote,
  toolsForChoice,
} from "../src/chat/toolCommands";
import { parseToolPackage } from "../src/chat/tools";
import type { CompletionRequest } from "../src/chat/transport";

const load = (f: string) => parseToolPackage(JSON.parse(readFileSync(`tools/${f}`, "utf8")));
const TOOLS = [...load("calculator.json"), ...load("wikipedia.json"), ...load("datetime.json")];

test("tool commands: aliases, prefixes and arguments", () => {
  assert.equal(findToolForCommand("calc", TOOLS)?.name, "calculator");
  assert.equal(findToolForCommand("wiki", TOOLS)?.name, "wikipedia_summary");
  assert.equal(findToolForCommand("calculator", TOOLS)?.name, "calculator");
  assert.equal(findToolForCommand("zzz", TOOLS), undefined);
  const calc = parseToolCommand("/calc 2+2", TOOLS, "es");
  assert.deepEqual(calc?.args, { expression: "2+2" });
  const wiki = parseToolCommand("/wiki Mérida (Yucatán)", TOOLS, "es-MX");
  assert.deepEqual(wiki?.args, { title: "Mérida (Yucatán)", lang: "es" });
  assert.deepEqual(argsFromText(TOOLS[1], '{"title":"Paris","lang":"en"}', "es"), { title: "Paris", lang: "en" });
  assert.equal(parseToolCommand("hola /calc 2", TOOLS, "es"), null);
  assert.equal(parseToolCommand("/recap", TOOLS, "es"), null);
  assert.match(toolCommandNote(TOOLS[0], "4"), /TOOL RESULT \(calculator, run by the user\):\n4/);
});

test("tool choice helpers", () => {
  assert.equal(openAIToolChoice(undefined), "auto");
  assert.equal(openAIToolChoice("required"), "required");
  assert.deepEqual(openAIToolChoice({ name: "calculator" }), { type: "function", function: { name: "calculator" } });
  assert.deepEqual(toolsForChoice(TOOLS, { name: "calculator" }).map((t) => t.name), ["calculator"]);
  assert.equal(toolsForChoice(TOOLS, { name: "missing" }).length, TOOLS.length);
  const schema = forcedJsonSchema([TOOLS[0]]) as { properties: { action: { enum: string[] }; tool: { enum: string[] } } };
  assert.deepEqual(schema.properties.action.enum, ["call_tool"]);
  assert.deepEqual(schema.properties.tool.enum, ["calculator"]);
});

function fakeTransport(replies: { content: string; toolCalls?: { id: string; name: string; arguments: string }[] }[]) {
  const requests: CompletionRequest[] = [];
  return {
    requests,
    transport: {
      async complete(request: CompletionRequest) {
        requests.push(request);
        const r = replies[Math.min(requests.length - 1, replies.length - 1)];
        return { content: r.content, toolCalls: r.toolCalls ?? [] };
      },
    },
  };
}

test("forced tool choice: native sends tool_choice + only the chosen tool on the first step", async () => {
  const f = fakeTransport([{ content: "", toolCalls: [{ id: "c1", name: "calculator", arguments: '{"expression":"1+1"}' }] }, { content: "2" }]);
  const out = await runAgentTurn({
    transport: f.transport,
    system: "sys",
    history: [{ id: "u", role: "user", content: "1+1?", at: 0 }],
    tools: TOOLS,
    mode: "native",
    maxSteps: 3,
    runTool: async () => ({ content: "2" }),
    signal: new AbortController().signal,
    toolChoice: { name: "calculator" },
  });
  assert.deepEqual(f.requests[0].toolChoice, { name: "calculator" });
  assert.equal((f.requests[0].tools as unknown[]).length, 1);
  assert.match(f.requests[0].messages[0].content, /MUST call the tool "calculator"/);
  // Second step: back to normal (all tools, no forced choice).
  assert.equal(f.requests[1].toolChoice, undefined);
  assert.equal((f.requests[1].tools as unknown[]).length, TOOLS.length);
  assert.equal(out.at(-1)?.content, "2");
});

test("forced tool choice: JSON mode uses a call-only schema", async () => {
  const f = fakeTransport([
    { content: '{"action":"call_tool","tool":"calculator","arguments":{"expression":"3*3"}}' },
    { content: '{"action":"respond","response":"9"}' },
  ]);
  const out = await runAgentTurn({
    transport: f.transport,
    system: "sys",
    history: [{ id: "u", role: "user", content: "3*3?", at: 0 }],
    tools: TOOLS,
    mode: "json",
    maxSteps: 3,
    runTool: async () => ({ content: "9" }),
    signal: new AbortController().signal,
    toolChoice: "required",
  });
  const s0 = f.requests[0].jsonSchema as { properties: { action: { enum: string[] } } };
  assert.deepEqual(s0.properties.action.enum, ["call_tool"]);
  const s1 = f.requests[1].jsonSchema as { properties: { action: { enum: string[] } } };
  assert.deepEqual(s1.properties.action.enum, ["respond", "call_tool"]);
  assert.equal(out.at(-1)?.content, "9");
});

// --- 3D avatar (VRM) ------------------------------------------------------------------------------
import { initialState, type State } from "@waidrin/engine";
import { visemeAt, visemeTimeline, vrmWeightsFor } from "../src/avatar/vrm/mapping";
import { GESTURES } from "../src/avatar/tags";
import { GESTURE_KEYFRAMES } from "../src/avatar/motion";
import { exportGameZip, importGameZip } from "../src/game/archive";
import { defaultExtras } from "../src/game/memory";
import { snapshotEngine } from "../src/game/saves";
import {
  addFacts,
  applyExtraction,
  dedupeFacts,
  emptyChatMemory,
  EXTRACTION_SCHEMA,
  extractionDue,
  extractionPrompt,
  memoryPrompt,
  mergeChatMemory,
  parseExtraction,
  selectFacts,
  similarity,
} from "../src/chat/memory";

test("vrm: expressions map to VRM presets, unknown → neutral", () => {
  assert.equal(vrmWeightsFor("joy").happy, 1);
  assert.equal(vrmWeightsFor("Anger").angry, 1);
  assert.equal(vrmWeightsFor("tristeza").sad, 1);
  assert.equal(vrmWeightsFor("Sorprendida").surprised, 1);
  assert.deepEqual(vrmWeightsFor("fear"), { happy: 0, angry: 0, sad: 0.5, relaxed: 0, surprised: 0.5 });
  assert.deepEqual(vrmWeightsFor("whatever"), { happy: 0, angry: 0, sad: 0, relaxed: 0, surprised: 0 });
  assert.deepEqual(vrmWeightsFor(undefined), vrmWeightsFor("neutral"));
});

test("vrm: viseme timeline from text (vowels open, pauses close)", () => {
  const tl = visemeTimeline("Hola, ¿qué tal?", 10);
  assert.equal(tl[0][1], ""); // "h"
  assert.equal(tl[1][1], "oh");
  assert.ok(tl.some((s) => s[1] === "aa") && tl.some((s) => s[1] === "ee"));
  assert.equal(tl.at(-1)?.[1], "");
  for (let i = 1; i < tl.length; i++) assert.ok(tl[i][0] >= tl[i - 1][0]);
  assert.equal(visemeAt(tl, -1), null);
  assert.equal(visemeAt(tl, 150)?.[1], "oh");
  assert.equal(visemeAt(tl, tl.at(-1)![0] + 1), null);
  // Faster speech = shorter timeline.
  assert.ok(visemeTimeline("Hola amigo", 20).at(-1)![0] < visemeTimeline("Hola amigo", 10).at(-1)![0]);
});

test("vrm: every gesture has 2D keyframes too (wave added)", () => {
  assert.ok(GESTURES.includes("wave"));
  for (const g of GESTURES) assert.ok(GESTURE_KEYFRAMES[g].length > 0, g);
});

// --- Persistent chat memory ------------------------------------------------------------------------

test("chat memory: add, dedupe and cap", () => {
  const a = addFacts([], ["Se llama Xiemox.", "Le gusta el café de olla", "  ", "Se llama Xiemox"], "c1", 1);
  assert.equal(a.added, 2);
  assert.ok(similarity("Le gusta el café de olla", "le gusta el cafe de olla.") >= 0.75);
  const b = addFacts(a.facts, ["Le gusta el café de olla con canela por la mañana, siempre"], "c2", 2);
  assert.equal(b.added, 1); // different enough
  const many = addFacts([], Array.from({ length: 100 }, (_, i) => `Fact number ${i} about topic${i}`), "c", 5);
  assert.equal(many.facts.length, 80);
  assert.equal(dedupeFacts([...a.facts, ...a.facts.map((f) => ({ ...f, id: `${f.id}x` }))]).length, 2);
});

test("chat memory: selection within budget (pinned first, keyword relevant), prompt text", () => {
  const facts = [
    { id: "1", text: "Vive en México", at: 1, chatId: "" },
    { id: "2", text: "Tiene un control Mocute 054", at: 2, chatId: "" },
    { id: "3", text: "Prefiere respuestas en español", at: 3, chatId: "", pinned: true },
  ];
  const sel = selectFacts(facts, "¿Cómo conecto mi control Mocute?", 22);
  assert.equal(sel[0].id, "3");
  assert.equal(sel[1].id, "2");
  assert.equal(sel.length, 2);
  const mem = { ...emptyChatMemory(), user: facts, characters: { ani: { name: "Ani", facts: [{ id: "a", text: "Ani y Xiemox se conocieron en Mérida", at: 1, chatId: "x" }] } } };
  const p = memoryPrompt(mem, { userName: "Xiemox", character: "Ani", context: "", budget: 300 });
  assert.match(p, /About Xiemox:\n- /);
  assert.match(p, /Between Xiemox and Ani:\n- Ani y Xiemox se conocieron en Mérida/);
  assert.equal(memoryPrompt(emptyChatMemory(), { userName: "X", context: "", budget: 300 }), "");
});

test("chat memory: short extraction for small models, lenient parsing, apply + merge", () => {
  const pr = extractionPrompt({ userName: "Xiemox", character: "Ani", transcript: "Xiemox: me llamo Xiemox", known: ["Vive en México"] });
  assert.ok(pr.system.length < 900);
  assert.match(pr.user, /Already known/);
  assert.equal((EXTRACTION_SCHEMA.properties as Record<string, { maxItems: number }>).user.maxItems, 4);
  assert.deepEqual(parseExtraction('Sure! {"user":["Se llama Xiemox"],"character":[]} ok'), { user: ["Se llama Xiemox"], character: [] });
  assert.deepEqual(parseExtraction("garbage"), { user: [], character: [] });
  assert.deepEqual(parseExtraction({ user: ["ok fact", 3, "- Le gusta el mole"], character: "x" }), { user: ["ok fact", "Le gusta el mole"], character: [] });
  const applied = applyExtraction(emptyChatMemory(), { user: ["Se llama Xiemox"], character: ["Ani le regaló una flor"] }, { character: "Ani", chatId: "c", now: 9 });
  assert.equal(applied.added, 2);
  assert.equal(applied.memory.characters.ani.facts[0].text, "Ani le regaló una flor");
  const merged = mergeChatMemory(applied.memory, { user: [{ id: "z", text: "Se llama Xiemox", at: 10 }, { id: "y", text: "Usa un Nubia Z80 Ultra", at: 11 }], characters: { Ani: { name: "Ani", facts: [] } } });
  assert.equal(merged.user.length, 2);
  assert.equal(mergeChatMemory(applied.memory, null), applied.memory);
  assert.equal(extractionDue(5, 6), false);
  assert.equal(extractionDue(6, 6), true);
});

test("chat memory travels in the game ZIP", () => {
  const mem = applyExtraction(emptyChatMemory(), { user: ["Se llama Xiemox"], character: [] }, { chatId: "c", now: 1 }).memory;
  const zip = exportGameZip({
    meta: { id: "g", name: "G", createdAt: 1, updatedAt: 1 },
    data: { version: 1, engine: snapshotEngine({ ...initialState, view: "chat" } as State), extras: defaultExtras("es") },
    images: [],
    appVersion: "t",
    chatMemory: mem,
  });
  const back = importGameZip(zip).chatMemory as typeof mem;
  assert.equal(back.user[0].text, "Se llama Xiemox");
  const none = exportGameZip({ meta: { id: "g", name: "G", createdAt: 1, updatedAt: 1 }, data: { version: 1, engine: snapshotEngine({ ...initialState, view: "chat" } as State), extras: defaultExtras("es") }, images: [], appVersion: "t" });
  assert.equal(importGameZip(none).chatMemory, null);
});

// --- Update check ---------------------------------------------------------------------------------
import { compareVersions, newestRelease, parseVersion } from "../src/updates";

test("update check: versions and newest release", () => {
  assert.deepEqual(parseVersion("v0.6.0-fase5"), [0, 6, 0]);
  assert.equal(parseVersion("nightly"), null);
  assert.ok(compareVersions("v0.6.1", "0.6.0") > 0);
  assert.equal(compareVersions("v0.6.0-fase5", "0.6.0"), 0);
  const r = newestRelease([
    { tag_name: "v0.5.1", html_url: "a", prerelease: true, published_at: "2026-12-01", assets: [] },
    { tag_name: "v0.6.1", html_url: "b", prerelease: true, published_at: "2026-12-04", assets: [{ name: "x.apk", browser_download_url: "u" }] },
    { tag_name: "v0.7.0", draft: true },
  ]);
  assert.equal(r?.tag, "v0.6.1");
  assert.equal(r?.apk, "u");
  assert.equal(newestRelease(null), null);
});

// --- Inline Markdown ------------------------------------------------------------------------------
import { parseInline } from "../src/components/markdownInline";

test("markdown: math asterisks are not emphasis; real emphasis still works", () => {
  const plain = (s: string) => assert.deepEqual(parseInline(s), [{ kind: "plain", text: s }], s);
  plain("12 * 8^2 = 12 * 64 = 768");
  plain("2*3*4 = 24");
  plain("a * b * c");
  plain("5 ** 2 = 25 and 3 ** 3");
  plain("*no closing");
  assert.deepEqual(parseInline("**Borin** nods. *Quietly*, he leaves."), [
    { kind: "bold", text: "Borin" },
    { kind: "plain", text: " nods. " },
    { kind: "italic", text: "Quietly" },
    { kind: "plain", text: ", he leaves." },
  ]);
  assert.deepEqual(parseInline("Result: 12 * 64 = 768, *really*."), [
    { kind: "plain", text: "Result: 12 * 64 = 768, " },
    { kind: "italic", text: "really" },
    { kind: "plain", text: "." },
  ]);
  assert.deepEqual(parseInline("*sonríe* y dice"), [
    { kind: "italic", text: "sonríe" },
    { kind: "plain", text: " y dice" },
  ]);
});
