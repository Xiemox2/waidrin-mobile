// SPDX-License-Identifier: AGPL-3.0-or-later
// Tool packages for the agent: a JSON manifest (name, description, JSON-schema
// parameters) plus an implementation that is either an HTTP request template or a
// small JavaScript function. No native code. Format documented in tools/README.md.

import * as z from "zod/v4";

const NAME = /^[A-Za-z0-9_-]{1,64}$/;

const HttpImplementation = z.object({
  type: z.literal("http"),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"),
  /** `{{param}}` is URL-encoded, `{{{param}}}` is inserted raw. Must be http(s). */
  url: z.string().min(1).max(4000),
  headers: z.record(z.string(), z.string()).optional(),
  /** Request body template: `{{param}}` is JSON-escaped, `{{{param}}}` raw. */
  body: z.string().max(20000).optional(),
  /** Dotted path into a JSON response, e.g. `data.items.0.title`. */
  resultPath: z.string().max(200).optional(),
  /** Remove HTML tags/scripts from the response text. */
  stripHtml: z.boolean().optional(),
  maxChars: z.number().int().positive().max(50000).optional(),
  timeoutMs: z.number().int().positive().max(60000).optional(),
});

const JsImplementation = z.object({
  type: z.literal("js"),
  /** Function body; receives `args` (and `context`) and returns a value or a Promise. */
  code: z.union([z.string().min(1), z.string().array().min(1)]),
  timeoutMs: z.number().int().positive().max(60000).optional(),
});

export const ToolManifestSchema = z.object({
  name: z.string().regex(NAME, "name must be 1-64 letters, digits, _ or -"),
  title: z.string().max(100).optional(),
  description: z.string().min(1).max(2000),
  version: z.string().max(40).optional(),
  author: z.string().max(100).optional(),
  parameters: z
    .object({
      type: z.literal("object"),
      properties: z.record(z.string(), z.unknown()).default({}),
      required: z.string().array().optional(),
    })
    .passthrough(),
  /** Declares that the tool uses the network (HTTP tools always do). */
  network: z.boolean().optional(),
  implementation: z.discriminatedUnion("type", [HttpImplementation, JsImplementation]),
});

export type ToolManifest = z.infer<typeof ToolManifestSchema>;

export const TOOL_FORMAT = "waidrin-tool/1";
export const TOOLS_PACKAGE_FORMAT = "waidrin-tools/1";

/** Parses a single tool (`waidrin-tool/1`) or a package of tools (`waidrin-tools/1`). */
export function parseToolPackage(input: unknown): ToolManifest[] {
  const raw = typeof input === "string" ? JSON.parse(input) : input;
  if (!raw || typeof raw !== "object") throw new Error("Not a tool manifest");
  const obj = raw as Record<string, unknown>;
  const items: unknown[] =
    obj.format === TOOLS_PACKAGE_FORMAT ? (Array.isArray(obj.tools) ? obj.tools : []) : obj.format === TOOL_FORMAT ? [obj] : [];
  if (items.length === 0) {
    throw new Error(`Unknown format: expected "format": "${TOOL_FORMAT}" or "${TOOLS_PACKAGE_FORMAT}"`);
  }
  return items.map((item, i) => {
    const result = ToolManifestSchema.safeParse(item);
    if (!result.success) {
      const issue = result.error.issues[0];
      throw new Error(`Tool #${i + 1}: ${issue.path.join(".") || "(root)"}: ${issue.message}`);
    }
    return result.data;
  });
}

export function usesNetwork(tool: ToolManifest): boolean {
  return tool.implementation.type === "http" || tool.network === true;
}

/** OpenAI `tools` array. */
export function toOpenAITools(tools: ToolManifest[]) {
  return tools.map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
}

// --- Execution -------------------------------------------------------------------------

export type FetchText = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface ToolRuntime {
  fetch: FetchText;
  locale?: string;
  timeZone?: string;
}

function valueText(v: unknown): string {
  if (v === undefined || v === null) return "";
  return typeof v === "string" ? v : typeof v === "object" ? JSON.stringify(v) : String(v);
}

/** Fills `{{{raw}}}` and `{{escaped}}` placeholders. */
export function renderTemplate(template: string, args: Record<string, unknown>, escape: (s: string) => string): string {
  return template
    .replace(/\{\{\{\s*([\w.-]+)\s*\}\}\}/g, (_, k) => valueText(args[k]))
    .replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, k) => escape(valueText(args[k])));
}

const jsonEscape = (s: string) => JSON.stringify(s).slice(1, -1);

export function pickPath(value: unknown, path: string): unknown {
  let current = value;
  for (const key of path.split(".").filter(Boolean)) {
    if (current === null || current === undefined) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

export function stripHtml(html: string): string {
  return html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function clipResult(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}\n…[truncated, ${text.length - max} more characters]`;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
    promise.then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (e) => {
        clearTimeout(id);
        reject(e);
      },
    );
  });
}

/** Checks required parameters are present (full JSON-schema validation is left to the tool). */
export function checkArguments(tool: ToolManifest, args: unknown): Record<string, unknown> {
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("Arguments must be a JSON object");
  const obj = args as Record<string, unknown>;
  const missing = (tool.parameters.required ?? []).filter((k) => obj[k] === undefined || obj[k] === null || obj[k] === "");
  if (missing.length > 0) throw new Error(`Missing required argument(s): ${missing.join(", ")}`);
  return obj;
}

// Globals hidden from JS tools. This is NOT a security sandbox (JavaScript engines in
// React Native offer none); it only keeps well-behaved tools away from network and
// native APIs. Only import JS tools you trust; they are disabled when imported.
const HIDDEN_GLOBALS = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "require",
  "globalThis",
  "global",
  "window",
  "self",
  "Function",
  "setTimeout",
  "setInterval",
  "nativeModuleProxy",
  "__turboModuleProxy",
  "__fbBatchedBridge",
  "HermesInternal",
  "process",
];

export async function runJsTool(code: string, args: Record<string, unknown>, context: Record<string, unknown>, timeoutMs: number) {
  const prelude = `"use strict";\nconst ${HIDDEN_GLOBALS.map((g) => `${g} = undefined`).join(", ")};\n`;
  // biome-ignore lint/security/noGlobalEval: documented, opt-in tool format (see tools/README.md)
  const fn = new Function("args", "context", `${prelude}${code}`) as (a: unknown, c: unknown) => unknown;
  return withTimeout(Promise.resolve().then(() => fn(Object.freeze({ ...args }), Object.freeze({ ...context }))), timeoutMs, "Tool");
}

/** Runs a tool and returns the text given back to the model. Throws on failure. */
export async function executeTool(tool: ToolManifest, rawArgs: unknown, runtime: ToolRuntime): Promise<string> {
  const args = checkArguments(tool, rawArgs);
  const impl = tool.implementation;
  if (impl.type === "js") {
    const code = Array.isArray(impl.code) ? impl.code.join("\n") : impl.code;
    const result = await runJsTool(code, args, { locale: runtime.locale ?? "en", timeZone: runtime.timeZone ?? "UTC" }, impl.timeoutMs ?? 5000);
    return clipResult(valueText(result) || "(no result)", 8000);
  }
  const url = renderTemplate(impl.url, args, encodeURIComponent);
  if (!/^https?:\/\//i.test(url)) throw new Error(`Only http(s) URLs are allowed: ${url.slice(0, 80)}`);
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(impl.headers ?? {})) headers[k] = renderTemplate(v, args, (s) => s);
  const body = impl.body !== undefined ? renderTemplate(impl.body, args, jsonEscape) : undefined;
  const controller = new AbortController();
  const timeout = impl.timeoutMs ?? 20000;
  const response = await withTimeout(
    runtime.fetch(url, { method: impl.method, headers, body, signal: controller.signal }),
    timeout,
    "Request",
  ).catch((e) => {
    controller.abort();
    throw e;
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
  let out = text;
  if (impl.resultPath) {
    try {
      out = valueText(pickPath(JSON.parse(text), impl.resultPath));
    } catch {
      throw new Error("The response is not JSON (resultPath set)");
    }
  }
  if (impl.stripHtml) out = stripHtml(out);
  return clipResult(out || "(empty response)", impl.maxChars ?? 4000);
}
