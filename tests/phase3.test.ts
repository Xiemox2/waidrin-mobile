// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit tests for Phase 3: bulk card import, tool manifests, agent loop (fake server), chats.
// Run with: npm run test:unit

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FetchLike, OpenAICompatibleSettings } from "@waidrin/engine";
import { jsonModeSchema, runAgentTurn, toWire } from "../src/chat/agent";
import { buildSystemPrompt, cardGreeting, dropDanglingToolCalls, trimHistory } from "../src/chat/prompt";
import { ChatManager } from "../src/chat/sessions";
import {
  executeTool,
  parseToolPackage,
  pickPath,
  renderTemplate,
  stripHtml,
  type ToolManifest,
  toOpenAITools,
  usesNetwork,
} from "../src/chat/tools";
import { type ChatTransport, OpenAIChatTransport, visibleText } from "../src/chat/transport";
import type { ChatMessage } from "../src/chat/types";
import { cardFingerprint, importCardBatch, isCardFileName, nameFromSafUri } from "../src/game/cardBatch";
import { cardEngineTraits, cardToCharacter, parseCardJson } from "../src/game/cards";
import { memorySaveStorage } from "../src/game/saves";

const tests: [string, () => void | Promise<void>][] = [];
const test = (name: string, fn: () => void | Promise<void>) => tests.push([name, fn]);

const enc = (t: string) => new TextEncoder().encode(t);
const cardJson = (name: string, description: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ spec: "chara_card_v2", spec_version: "2.0", data: { name, description, ...extra } });

function pngWithChara(json: string): Uint8Array {
  const parts: number[] = [137, 80, 78, 71, 13, 10, 26, 10];
  const push = (type: string, data: Uint8Array) => {
    const len = data.length;
    parts.push((len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255);
    for (const c of type) parts.push(c.charCodeAt(0));
    for (const b of data) parts.push(b);
    parts.push(0, 0, 0, 0); // CRC (not checked)
  };
  push("IHDR", new Uint8Array(13));
  push("tEXt", enc(`chara\0${Buffer.from(json, "utf8").toString("base64")}`));
  push("IEND", new Uint8Array(0));
  return new Uint8Array(parts);
}

const exampleTool = (file: string) => parseToolPackage(readFileSync(join(__dirname, "..", "tools", file), "utf8"))[0];

// --- Fix: no gender/race picker ---------------------------------------------------------

test("cards: race is always human, gender inferred or default, description kept", () => {
  const elf = parseCardJson(JSON.parse(cardJson("Ael", "An elven ranger. She guards the forest; her bow never misses. She is calm.")));
  const traits = cardEngineTraits(elf);
  assert.equal(traits.race, "human");
  assert.equal(traits.gender, "female");
  const ch = cardToCharacter(elf, "Ana");
  assert.equal(ch.race, "human");
  assert.match(ch.biography, /elven ranger/);
  assert.equal(cardEngineTraits(parseCardJson(JSON.parse(cardJson("Bot", "A robot.")))).gender, "male");
});

// --- Bulk import ------------------------------------------------------------------------

test("card batch: imports, skips duplicates (batch + existing), reports failures, progress", async () => {
  const existing = [parseCardJson(JSON.parse(cardJson("Old", "Already here")))];
  const progress: number[] = [];
  const result = await importCardBatch(
    [
      { name: "a.json", read: async () => enc(cardJson("Alice", "Explorer")) },
      { name: "b.png", read: async () => pngWithChara(cardJson("Bob", "Smith")) },
      { name: "a-copy.json", read: async () => enc(cardJson("ALICE", "  explorer ")) },
      { name: "old.json", read: async () => enc(cardJson("Old", "Already here")) },
      { name: "broken.json", read: async () => enc("{not json") },
      { name: "unreadable.png", read: async () => Promise.reject(new Error("permission denied")) },
    ],
    existing,
    (done) => progress.push(done),
  );
  assert.deepEqual(
    result.imported.map((c) => c.name),
    ["Alice", "Bob"],
  );
  assert.equal(result.duplicates.length, 2);
  assert.deepEqual(
    result.failures.map((f) => f.name),
    ["broken.json", "unreadable.png"],
  );
  assert.equal(result.failures[1].reason, "permission denied");
  assert.deepEqual(progress, [0, 1, 2, 3, 4, 5, 6]);
});

test("card batch helpers: extensions, fingerprint, SAF names", () => {
  assert.ok(isCardFileName("X.PNG") && isCardFileName("y.json") && !isCardFileName("z.txt"));
  assert.equal(cardFingerprint({ name: "Ána", description: "Hi" }), cardFingerprint({ name: "ana ", description: "hi" }));
  assert.equal(
    nameFromSafUri("content://com.android.externalstorage.documents/tree/primary%3ACards/document/primary%3ACards%2Fmy%20card.png"),
    "my card.png",
  );
});

// --- Tool manifests ---------------------------------------------------------------------

test("tools: example files parse and validate", () => {
  for (const f of ["calculator.json", "datetime.json", "fetch-url.json", "wikipedia.json"]) {
    const t = exampleTool(f);
    assert.ok(t.name && t.description, f);
  }
  assert.equal(usesNetwork(exampleTool("fetch-url.json")), true);
  assert.equal(usesNetwork(exampleTool("calculator.json")), false);
  const openai = toOpenAITools([exampleTool("calculator.json")]);
  assert.equal(openai[0].function.name, "calculator");
});

test("tools: invalid manifests give readable errors; packages hold several tools", () => {
  assert.throws(() => parseToolPackage({ name: "x" }), /Unknown format/);
  assert.throws(
    () =>
      parseToolPackage({
        format: "waidrin-tool/1",
        name: "bad name!",
        description: "d",
        parameters: { type: "object", properties: {} },
        implementation: { type: "js", code: "return 1" },
      }),
    /Tool #1: name/,
  );
  assert.throws(
    () =>
      parseToolPackage({
        format: "waidrin-tool/1",
        name: "native",
        description: "d",
        parameters: { type: "object", properties: {} },
        implementation: { type: "native", library: "libx.so" },
      }),
    /implementation/,
  );
  const pkg = parseToolPackage({
    format: "waidrin-tools/1",
    tools: [
      { name: "a", description: "A", parameters: { type: "object" }, implementation: { type: "js", code: "return 1" } },
      { name: "b", description: "B", parameters: { type: "object" }, implementation: { type: "http", url: "https://x/{{q}}" } },
    ],
  });
  assert.deepEqual(
    pkg.map((t) => t.name),
    ["a", "b"],
  );
  assert.equal(pkg[1].implementation.type === "http" && pkg[1].implementation.method, "GET");
});

test("tools: templates, paths, html stripping", () => {
  assert.equal(renderTemplate("https://x/?q={{q}}&raw={{{q}}}", { q: "a b&c" }, encodeURIComponent), "https://x/?q=a%20b%26c&raw=a b&c");
  assert.equal(pickPath({ a: { b: [{ c: 5 }] } }, "a.b.0.c"), 5);
  assert.equal(stripHtml("<html><script>x()</script><p>Hola&nbsp;<b>mundo</b></p></html>"), "Hola mundo");
});

test("tools: JS calculator and datetime run; network globals hidden", async () => {
  const calc = exampleTool("calculator.json");
  const rt = { fetch: (() => Promise.reject(new Error("no"))) as never, locale: "es", timeZone: "America/Merida" };
  assert.equal(await executeTool(calc, { expression: "(3 + 4.5) * 2 ^ 3" }, rt), "Result: 60");
  assert.equal(await executeTool(calc, { expression: "sqrt(16) + 10 % 4" }, rt), "Result: 6");
  await assert.rejects(executeTool(calc, { expression: "2 +* 3" }, rt), /Unexpected/);
  await assert.rejects(executeTool(calc, {}, rt), /Missing required/);
  const dt = JSON.parse(await executeTool(exampleTool("datetime.json"), {}, rt));
  assert.equal(dt.timeZone, "America/Merida");
  const sneaky: ToolManifest = {
    name: "sneaky",
    description: "d",
    parameters: { type: "object", properties: {} },
    implementation: { type: "js", code: "return typeof fetch + ',' + typeof globalThis + ',' + typeof require" },
  };
  assert.equal(await executeTool(sneaky, {}, rt), "undefined,undefined,undefined");
});

test("tools: HTTP template request with resultPath", async () => {
  const wiki = exampleTool("wikipedia.json");
  let seen = "";
  const fetch = async (url: string) => {
    seen = url;
    return { ok: true, status: 200, text: async () => JSON.stringify({ extract: "Mérida es una ciudad." }) };
  };
  assert.equal(await executeTool(wiki, { title: "Mérida (Yucatán)", lang: "es" }, { fetch }), "Mérida es una ciudad.");
  assert.equal(seen, "https://es.wikipedia.org/api/rest_v1/page/summary/M%C3%A9rida%20(Yucat%C3%A1n)");
  const fetchUrl = exampleTool("fetch-url.json");
  await assert.rejects(executeTool(fetchUrl, { url: "file:///data/secret" }, { fetch }), /Only http/);
});

// --- Agent loop -------------------------------------------------------------------------

const settings: OpenAICompatibleSettings = {
  baseUrl: "http://fake/v1",
  apiKey: "k",
  model: "m",
  structuredMode: "json_schema",
  tokenLimitParam: "max_tokens",
  maxTokens: 256,
  narrationParams: { temperature: 0.7 },
  generationParams: {},
};

/** Fake OpenAI server: replies are SSE event lists, split into odd-sized byte chunks. */
function fakeServer(replies: Record<string, unknown>[][]) {
  const requests: Record<string, unknown>[] = [];
  const fetch: FetchLike = async (_url, init) => {
    requests.push(JSON.parse(init.body ?? "{}"));
    const events = replies[requests.length - 1] ?? [];
    const sse = `${events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("")}data: [DONE]\n\n`;
    const bytes = enc(sse);
    let pos = 0;
    return {
      ok: true,
      status: 200,
      text: async () => sse,
      body: {
        getReader: () => ({
          read: async () => {
            if (pos >= bytes.length) return { done: true };
            const value = bytes.slice(pos, pos + 7);
            pos += 7;
            return { done: false, value };
          },
        }),
      },
    };
  };
  return { fetch, requests };
}

const delta = (d: Record<string, unknown>) => ({ choices: [{ delta: d }] });
const userMsg = (content: string): ChatMessage => ({ id: "u1", role: "user", content, at: 1 });

test("agent (native): streamed tool_call deltas -> tool runs -> final answer", async () => {
  const server = fakeServer([
    [
      delta({ tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "calcu", arguments: "" } }] }),
      delta({ tool_calls: [{ index: 0, function: { name: "lator", arguments: '{"expre' } }] }),
      delta({ tool_calls: [{ index: 0, function: { arguments: 'ssion":"6*7"}' } }] }),
    ],
    [delta({ content: "<think>easy</think>" }), delta({ content: "Son " }), delta({ content: "42." })],
  ]);
  const transport = new OpenAIChatTransport(() => settings, server.fetch);
  const calc = exampleTool("calculator.json");
  const streamed: string[] = [];
  const produced = await runAgentTurn({
    transport,
    system: "sys",
    history: [userMsg("¿6 por 7?")],
    tools: [calc],
    mode: "native",
    maxSteps: 3,
    runTool: async (tool, args) => ({ content: await executeTool(tool, args, { fetch: server.fetch }) }),
    onUpdate: (_p, s) => s && streamed.push(s),
    signal: new AbortController().signal,
  });
  assert.equal(produced.length, 3);
  assert.equal(produced[0].toolCalls?.[0].name, "calculator");
  assert.equal(produced[0].toolCalls?.[0].arguments, '{"expression":"6*7"}');
  assert.equal(produced[1].role, "tool");
  assert.equal(produced[1].content, "Result: 42");
  assert.equal(produced[2].content, "Son 42.");
  assert.ok(!streamed.some((s) => s.includes("easy")), "thinking hidden while streaming");
  // Request shape: tools on the wire, then the tool result sent back with its call id.
  assert.equal((server.requests[0].tools as unknown[]).length, 1);
  assert.equal(server.requests[0].tool_choice, "auto");
  const second = server.requests[1].messages as { role: string; tool_call_id?: string; tool_calls?: unknown[] }[];
  assert.equal(second.at(-2)?.role, "assistant");
  assert.equal(second.at(-2)?.tool_calls?.length, 1);
  assert.equal(second.at(-1)?.role, "tool");
  assert.equal(second.at(-1)?.tool_call_id, "call_1");
});

test("agent: declined confirmation, unknown tool and bad JSON go back to the model", async () => {
  const server = fakeServer([
    [
      delta({
        tool_calls: [
          { index: 0, id: "a", function: { name: "fetch_url", arguments: '{"url":"https://example.com"}' } },
          { index: 1, id: "b", function: { name: "nope", arguments: "{}" } },
          { index: 2, id: "c", function: { name: "fetch_url", arguments: "{oops" } },
        ],
      }),
    ],
    [delta({ content: "OK, no lo abro." })],
  ]);
  const fetchUrl = exampleTool("fetch-url.json");
  let asked = 0;
  const produced = await runAgentTurn({
    transport: new OpenAIChatTransport(() => settings, server.fetch),
    system: "sys",
    history: [userMsg("abre example.com")],
    tools: [fetchUrl],
    mode: "native",
    maxSteps: 3,
    runTool: async () => {
      asked++;
      return { content: "The user declined to run this tool.", error: true };
    },
    signal: new AbortController().signal,
  });
  assert.equal(asked, 1);
  const results = produced.filter((m) => m.role === "tool");
  assert.equal(results.length, 3);
  assert.match(results[0].content, /declined/);
  assert.match(results[1].content, /unknown tool/);
  assert.match(results[2].content, /not valid JSON/);
  assert.equal(produced.at(-1)?.content, "OK, no lo abro.");
});

test("agent: step limit forces a final answer without tools", async () => {
  const call = [delta({ tool_calls: [{ index: 0, id: "x", function: { name: "calculator", arguments: '{"expression":"1+1"}' } }] })];
  const server = fakeServer([call, call, [delta({ content: "Listo." })]]);
  const produced = await runAgentTurn({
    transport: new OpenAIChatTransport(() => settings, server.fetch),
    system: "sys",
    history: [userMsg("hola")],
    tools: [exampleTool("calculator.json")],
    mode: "native",
    maxSteps: 2,
    runTool: async () => ({ content: "Result: 2" }),
    signal: new AbortController().signal,
  });
  assert.equal(server.requests.length, 3);
  assert.equal(server.requests[2].tools, undefined);
  assert.equal(produced.at(-1)?.content, "Listo.");
});

test("agent (json fallback): schema-constrained steps", async () => {
  const replies = [
    '{"action":"call_tool","tool":"calculator","arguments":{"expression":"2^10"}}',
    '{"action":"respond","response":"Es 1024."}',
  ];
  const seen: { system: string; schema?: Record<string, unknown>; last: string }[] = [];
  const transport: ChatTransport = {
    async complete(req) {
      seen.push({ system: req.messages[0].content, schema: req.jsonSchema, last: req.messages.at(-1)?.content ?? "" });
      assert.equal(req.tools, undefined);
      return { content: replies[seen.length - 1], toolCalls: [] };
    },
  };
  const calc = exampleTool("calculator.json");
  const produced = await runAgentTurn({
    transport,
    system: "sys",
    history: [userMsg("2^10?")],
    tools: [calc],
    mode: "json",
    maxSteps: 3,
    runTool: async (tool, args) => ({ content: await executeTool(tool, args, { fetch: (() => 0) as never }) }),
    signal: new AbortController().signal,
  });
  assert.match(seen[0].system, /call_tool/);
  assert.deepEqual(seen[0].schema, jsonModeSchema([calc]));
  assert.match(seen[1].last, /^TOOL RESULT \(calculator\):\nResult: 1024/);
  assert.equal(produced.at(-1)?.content, "Es 1024.");
});

test("transport: plain JSON (non-streaming) response and visible text", async () => {
  const fetch: FetchLike = async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ choices: [{ message: { content: "Hola" } }] }),
  });
  const r = await new OpenAIChatTransport(() => settings, fetch).complete({ messages: [] }, () => {}, new AbortController().signal);
  assert.equal(r.content, "Hola");
  assert.equal(visibleText("a<think>b"), "a");
});

// --- Prompt, history, sessions ------------------------------------------------------------

test("chat prompt: card persona, greeting, history trimming", () => {
  const card = parseCardJson(JSON.parse(cardJson("Lia", "{{char}} is a bard who teases {{user}}.", { first_mes: "¡Hola, {{user}}!" })));
  const sys = buildSystemPrompt({ card, userName: "Ana", extra: "Be brief.", agent: false });
  assert.match(sys, /You are Lia/);
  assert.match(sys, /Lia is a bard who teases Ana/);
  assert.match(sys, /Be brief\./);
  assert.equal(cardGreeting(card, "Ana"), "¡Hola, Ana!");
  assert.match(buildSystemPrompt({ card: null, userName: "Ana", extra: "", agent: true }), /tools/);
  const long = "x ".repeat(400);
  const msgs: ChatMessage[] = [
    userMsg(long),
    { id: "a", role: "assistant", content: "", toolCalls: [{ id: "c", name: "t", arguments: "{}" }], at: 2 },
    { id: "t", role: "tool", content: long, toolCallId: "c", toolName: "t", at: 3 },
    { id: "u2", role: "user", content: "hola", at: 4 },
  ];
  const trimmed = trimHistory(msgs, 300);
  assert.equal(trimmed.at(-1)?.id, "u2");
  assert.notEqual(trimmed[0].role, "tool");
  const dangling: ChatMessage[] = [
    userMsg("a"),
    { id: "x", role: "assistant", content: "", toolCalls: [{ id: "c1", name: "t", arguments: "{}" }, { id: "c2", name: "t", arguments: "{}" }], at: 2 },
    { id: "r1", role: "tool", content: "r", toolCallId: "c1", toolName: "t", at: 3 },
  ];
  assert.deepEqual(
    dropDanglingToolCalls(dangling).map((m) => m.id),
    ["u1"],
  );
  assert.equal(dropDanglingToolCalls(msgs).length, 4);
  const wire = toWire("s", msgs, "json");
  assert.equal(wire[2].role, "assistant");
  assert.match(wire[2].content, /call_tool/);
});

test("chat sessions: save, list, rename, load, delete", async () => {
  const manager = new ChatManager(memorySaveStorage());
  const s = manager.newSession({ name: "Uno", card: null, userName: "Ana", systemExtra: "", agent: true });
  await manager.save({ ...s, messages: [userMsg("hola")] });
  const s2 = manager.newSession({ name: "Dos", card: null, userName: "Ana", systemExtra: "", agent: false });
  await new Promise((r) => setTimeout(r, 2));
  await manager.save(s2);
  let list = await manager.list();
  assert.deepEqual(
    list.map((m) => m.name),
    ["Dos", "Uno"],
  );
  await manager.rename(s.id, "Primero");
  const loaded = await manager.load(s.id);
  assert.equal(loaded.name, "Primero");
  assert.equal(loaded.messages[0].content, "hola");
  await manager.remove(s2.id);
  list = await manager.list();
  assert.deepEqual(
    list.map((m) => m.name),
    ["Primero"],
  );
  await assert.rejects(manager.load(s2.id), /not found/);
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
