// SPDX-License-Identifier: AGPL-3.0-or-later
// End-to-end test of the Waidrin state machine against a fake OpenAI-compatible
// streaming server (SSE). Run with: npm run test:engine

import assert from "node:assert/strict";
import { type FetchLike, getState, next, OpenAICompatibleBackend, type StructuredOutputMode } from "../src";

type JsonSchema = Record<string, any>;

function sample(schema: JsonSchema, n = 0): unknown {
  if (schema.const !== undefined) return schema.const;
  if (schema.enum) return schema.enum[n % schema.enum.length];
  switch (schema.type) {
    case "object":
      return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([k, v]) => [k, sample(v as JsonSchema, n)]));
    case "array":
      return Array.from({ length: schema.minItems ?? 1 }, (_, i) => sample(schema.items, i));
    case "integer":
    case "number":
      return 0;
    case "boolean":
      return false;
    default:
      return `Sample text ${n}`;
  }
}

let requests = 0;
let narrations = 0;

function makeFetch(mode: StructuredOutputMode): FetchLike {
  return async (_url, init) => {
    requests++;
    const body = JSON.parse(init.body ?? "{}");
    let content: string;
    if (body.response_format?.type === "json_schema") {
      const schema = body.response_format.json_schema.schema;
      // Location change check: say "yes" (still here) so the flow stays simple.
      content = JSON.stringify(sample(schema));
      if (JSON.stringify(schema).includes('"yes"')) content = JSON.stringify({ value: "yes" });
    } else if (mode !== "json_schema" && body.messages[1].content.includes("JSON schema")) {
      const schema = JSON.parse(body.messages[1].content.split("JSON schema, without any other text:\n")[1]);
      content = `Sure! \`\`\`json\n${JSON.stringify(sample(schema))}\n\`\`\``;
      if (JSON.stringify(schema).includes('"yes"')) content = '{"value":"yes"}';
    } else {
      narrations++;
      content = "You step into the tavern. **Sample text 0** waves at you.\n\nThe fire crackles.";
    }
    // Stream it in small SSE chunks, split mid-line to exercise buffering.
    const sse = `${content
      .match(/.{1,7}/gs)!
      .map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`)
      .join("")}data: [DONE]\n\n`;
    const bytes = new TextEncoder().encode(sse);
    let offset = 0;
    return {
      ok: true,
      status: 200,
      text: async () => sse,
      body: {
        getReader: () => ({
          read: async () => {
            if (offset >= bytes.length) return { done: true };
            const chunk = bytes.slice(offset, offset + 13);
            offset += 13;
            return { done: false, value: chunk };
          },
        }),
      },
    };
  };
}

async function run(mode: StructuredOutputMode) {
  requests = 0;
  narrations = 0;
  const backend = new OpenAICompatibleBackend(
    () => ({
      baseUrl: "http://fake/v1",
      apiKey: "",
      model: "test",
      structuredMode: mode,
      tokenLimitParam: "both",
      maxTokens: 512,
      narrationParams: {},
      generationParams: {},
    }),
    makeFetch(mode),
  );
  getState().set((s) => {
    s.backends = { test: backend };
    s.activeBackend = "test";
    s.language = "es";
    s.view = "welcome";
    s.events = [];
    s.actions = [];
  });

  // An abort() while idle (e.g. a screen unmounting) must not break the next request.
  backend.abort();
  await next(); // welcome -> connection
  assert.equal(getState().view, "connection");
  await next(); // connection check -> genre
  assert.equal(getState().view, "genre");
  await next(); // -> character
  await next(); // world + protagonist -> scenario
  assert.equal(getState().view, "scenario");
  await next(); // location + characters -> chat
  assert.equal(getState().view, "chat");
  assert.equal(getState().characters.length, 5);
  await next(); // opening narration + actions
  assert.equal(getState().actions.length, 3);
  await next("Order a drink"); // a turn
  const events = getState().events;
  assert.ok(events.some((e) => e.type === "action"));
  assert.ok(events.filter((e) => e.type === "narration").length >= 2);
  assert.ok(events.some((e) => e.type === "character_introduction"));
  console.log(`[${mode}] OK — ${requests} requests, ${narrations} narrations, ${events.length} events`);
}

(async () => {
  for (const mode of ["json_schema", "json_object", "prompt"] as const) {
    await run(mode);
  }
  console.log("All engine flow tests passed.");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
