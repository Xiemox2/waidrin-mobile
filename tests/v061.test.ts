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
