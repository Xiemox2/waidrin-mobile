// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2025  Philipp Emanuel Weidmann <pew@worldwidemann.com>
// Modified 2026 for Waidrin Mobile by Hern (a Grok Bot) for Xiemox2:
// - the `Backend` interface is unchanged, but the default backend no longer
//   depends on the `openai` SDK (which needs browser/Node streaming APIs).
// - `BaseBackend` holds the shared logic (streaming accumulation, structured
//   output via JSON schema, tolerant JSON parsing) so that several transports
//   can plug in: OpenAI-compatible HTTP (cloud API or LAN server) and
//   on-device inference (llama.cpp via llama.rn, implemented in the app).
// - structured output can use `json_schema`, `json_object` or plain prompting,
//   because not every server supports constrained generation.

import * as z from "zod/v4";
import type { Prompt } from "./prompts";
import { getState } from "./state";

export type TokenCallback = (token: string, count: number) => void;

export interface Backend {
  getNarration(prompt: Prompt, onToken?: TokenCallback): Promise<string>;

  getObject<Schema extends z.ZodType, Type extends z.infer<Schema>>(
    prompt: Prompt,
    schema: Schema,
    onToken?: TokenCallback,
  ): Promise<Type>;

  abort(): void;

  isAbortError(error: unknown): boolean;
}

/**
 * How structured (JSON) output is requested from the model.
 * - json_schema: `response_format: {type: "json_schema"}` (llama.cpp server, OpenAI, many others)
 * - json_object: `response_format: {type: "json_object"}` + schema in the prompt
 * - prompt: schema in the prompt only, response parsed tolerantly
 */
export type StructuredOutputMode = "json_schema" | "json_object" | "prompt";

export interface GenerationRequest {
  prompt: Prompt;
  /** Sampler parameters (temperature, min_p, ...). */
  params: Record<string, unknown>;
  /** JSON schema for constrained generation, if any. */
  jsonSchema?: Record<string, unknown>;
  /** How the JSON schema should be enforced. */
  structuredMode?: StructuredOutputMode;
}

export class BackendAbortError extends Error {
  constructor() {
    super("Aborted");
    this.name = "AbortError";
  }
}

/** Removes `<think>...</think>` blocks that reasoning models may emit. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/^[\s\S]*?<\/think>/, "").trim();
}

/** Parses a JSON value from a model response, tolerating code fences and surrounding text. */
export function parseJsonLoose(text: string): unknown {
  const cleaned = stripThinking(text)
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    // Fall through to extraction.
  }

  const starts = ["{", "[", '"'].map((c) => cleaned.indexOf(c)).filter((i) => i >= 0);
  if (starts.length > 0) {
    const start = Math.min(...starts);
    const open = cleaned[start];
    const close = open === "{" ? "}" : open === "[" ? "]" : '"';
    const end = cleaned.lastIndexOf(close);
    if (end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
  }

  // Last resort: bare words like yes/no.
  return cleaned.replace(/^["']|["']$/g, "");
}

/** Longest string the schema sent to the model may allow (llama.cpp grammars reject huge repetitions). */
export const MAX_SCHEMA_STRING_LENGTH = 1000;

/**
 * Makes a JSON schema friendlier for constrained decoding:
 * caps `maxLength` (llama.cpp fails with "failed to parse grammar" on very large
 * repetition counts) and drops the safe-integer bounds Zod adds to `z.int()`.
 * The response is still validated against the original Zod schema.
 */
export function sanitizeJsonSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(sanitizeJsonSchema);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === "maxLength" && typeof value === "number") {
      out[key] = Math.min(value, MAX_SCHEMA_STRING_LENGTH);
    } else if ((key === "minimum" || key === "maximum") && typeof value === "number" && Math.abs(value) >= 2 ** 31) {
      // Skip Zod's ±Number.MAX_SAFE_INTEGER bounds.
    } else {
      out[key] = sanitizeJsonSchema(value);
    }
  }
  return out;
}

export abstract class BaseBackend implements Backend {
  protected controller = new AbortController();
  /** Number of requests in flight; abort() is a no-op when idle. */
  private activeRequests = 0;

  /** Sampler params for narration (free text) requests. */
  protected abstract getNarrationParams(): Record<string, unknown>;

  /** Sampler params for structured (JSON) requests. */
  protected abstract getGenerationParams(): Record<string, unknown>;

  /** Structured output mode supported by this transport. */
  protected abstract getStructuredMode(): StructuredOutputMode;

  /** Yields generated text chunks. Must honour `signal`. */
  protected abstract stream(request: GenerationRequest, signal: AbortSignal): AsyncGenerator<string>;

  async getResponse(request: GenerationRequest, onToken?: TokenCallback): Promise<string> {
    const state = getState();

    if (state.logPrompts) {
      console.log(request.prompt.user);
    }

    if (state.logParams) {
      console.log(request.params);
    }

    let response = "";
    let count = 0;

    // Send empty update at the start of the streaming process
    // to facilitate displaying progress indicators.
    if (onToken) {
      onToken("", 0);
    }

    // An abort() issued while idle must not poison the next request.
    if (this.controller.signal.aborted) {
      this.controller = new AbortController();
    }
    const signal = this.controller.signal;
    this.activeRequests++;

    try {
      for await (const token of this.stream(request, signal)) {
        if (signal.aborted) {
          throw new BackendAbortError();
        }

        response += token;
        count++;

        if (onToken) {
          onToken(token, count);
        }
      }

      if (signal.aborted) {
        throw new BackendAbortError();
      }
    } catch (error) {
      if (signal.aborted) {
        throw new BackendAbortError();
      }
      throw error;
    } finally {
      this.activeRequests--;
      // An AbortController cannot be reused after calling abort().
      if (signal.aborted) {
        this.controller = new AbortController();
      }
    }

    if (state.logResponses) {
      console.log(response);
    }

    return response;
  }

  async getNarration(prompt: Prompt, onToken?: TokenCallback): Promise<string> {
    const text = await this.getResponse({ prompt, params: this.getNarrationParams() }, onToken);
    return stripThinking(text);
  }

  async getObject<Schema extends z.ZodType, Type extends z.infer<Schema>>(
    prompt: Prompt,
    schema: Schema,
    onToken?: TokenCallback,
  ): Promise<Type> {
    // Many APIs require the root of a JSON schema to be an object,
    // so non-object schemas (arrays, enums, literals) are wrapped.
    const rawJsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
    const wrap = rawJsonSchema.type !== "object";
    const requestSchema: z.ZodType = wrap ? z.object({ value: schema }) : schema;
    const jsonSchema = sanitizeJsonSchema(z.toJSONSchema(requestSchema)) as Record<string, unknown>;
    delete jsonSchema.$schema;

    const mode = this.getStructuredMode();
    let finalPrompt = prompt;

    if (mode !== "json_schema") {
      finalPrompt = {
        system: prompt.system,
        user: `${prompt.user}\n\nRespond ONLY with a JSON object that conforms to the following JSON schema, without any other text:\n${JSON.stringify(jsonSchema)}`,
      };
    }

    const response = await this.getResponse(
      {
        prompt: finalPrompt,
        params: this.getGenerationParams(),
        jsonSchema,
        structuredMode: mode,
      },
      onToken,
    );

    const parsed = parseJsonLoose(response);

    if (wrap) {
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && "value" in parsed) {
        return schema.parse((parsed as { value: unknown }).value) as Type;
      }
      // The model answered with the bare value.
      return schema.parse(parsed) as Type;
    }

    return schema.parse(parsed) as Type;
  }

  abort(): void {
    if (this.activeRequests > 0) {
      this.controller.abort();
    }
  }

  isAbortError(error: unknown): boolean {
    return error instanceof BackendAbortError || (error instanceof Error && error.name === "AbortError");
  }
}

// --- OpenAI-compatible HTTP backend (cloud API or LAN server) -----------------

export type TokenLimitParam = "both" | "max_tokens" | "max_completion_tokens";

export interface OpenAICompatibleSettings {
  /** Base URL including the version prefix, e.g. http://192.168.1.20:8080/v1 */
  baseUrl: string;
  apiKey: string;
  model: string;
  structuredMode: StructuredOutputMode;
  tokenLimitParam: TokenLimitParam;
  maxTokens: number;
  narrationParams: Record<string, unknown>;
  generationParams: Record<string, unknown>;
  extraHeaders?: Record<string, string>;
}

/** Minimal fetch signature, so a streaming-capable implementation (e.g. `expo/fetch`) can be injected. */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
  body?: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> } } | null;
}>;

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

function decodeUtf8Chunk(decoder: TextDecoder | null, bytes: Uint8Array): string {
  if (decoder) {
    return decoder.decode(bytes, { stream: true });
  }
  // Fallback (ASCII-safe; multibyte sequences split across chunks may be garbled).
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  try {
    return decodeURIComponent(escape(out));
  } catch {
    return out;
  }
}

export class OpenAICompatibleBackend extends BaseBackend {
  constructor(
    private readonly getSettings: () => OpenAICompatibleSettings,
    private readonly fetchImpl: FetchLike,
  ) {
    super();
  }

  protected getNarrationParams() {
    return this.getSettings().narrationParams;
  }

  protected getGenerationParams() {
    return this.getSettings().generationParams;
  }

  protected getStructuredMode() {
    return this.getSettings().structuredMode;
  }

  private headers(): Record<string, string> {
    const settings = this.getSettings();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      ...(settings.extraHeaders ?? {}),
    };
    if (settings.apiKey) {
      headers.Authorization = `Bearer ${settings.apiKey}`;
    }
    return headers;
  }

  /** Lists model IDs from GET /models (useful to test a connection). */
  async listModels(): Promise<string[]> {
    const response = await this.fetchImpl(joinUrl(this.getSettings().baseUrl, "models"), {
      method: "GET",
      headers: this.headers(),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
    }
    const json = JSON.parse(text) as { data?: { id: string }[] };
    return (json.data ?? []).map((m) => m.id);
  }

  protected async *stream(request: GenerationRequest, signal: AbortSignal): AsyncGenerator<string> {
    const settings = this.getSettings();

    const body: Record<string, unknown> = {
      stream: true,
      model: settings.model,
      messages: [
        { role: "system", content: request.prompt.system },
        { role: "user", content: request.prompt.user },
      ],
      ...request.params,
    };

    if (settings.tokenLimitParam === "both" || settings.tokenLimitParam === "max_tokens") {
      body.max_tokens = settings.maxTokens;
    }
    if (settings.tokenLimitParam === "both" || settings.tokenLimitParam === "max_completion_tokens") {
      body.max_completion_tokens = settings.maxTokens;
    }

    if (request.jsonSchema && request.structuredMode === "json_schema") {
      body.response_format = {
        type: "json_schema",
        json_schema: { name: "schema", strict: true, schema: request.jsonSchema },
      };
    } else if (request.jsonSchema && request.structuredMode === "json_object") {
      body.response_format = { type: "json_object" };
    }

    const response = await this.fetchImpl(joinUrl(settings.baseUrl, "chat/completions"), {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(body),
      signal,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`HTTP ${response.status}: ${text.slice(0, 500)}`);
    }

    const parseLine = function* (line: string): Generator<string, boolean> {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) return false;
      const data = trimmed.slice(5).trim();
      if (data === "[DONE]") return true;
      try {
        const chunk = JSON.parse(data) as {
          choices?: { delta?: { content?: string | null }; text?: string; finish_reason?: string | null }[];
        };
        const choice = chunk.choices?.[0];
        if (!choice) return false;
        const content = choice.delta?.content ?? choice.text;
        if (content) yield content;
        return !!choice.finish_reason;
      } catch {
        return false;
      }
    };

    const reader = response.body?.getReader?.();

    if (!reader) {
      // No streaming support in this environment: parse the whole SSE payload at once.
      const text = await response.text();
      for (const line of text.split("\n")) {
        const done = yield* parseLine(line);
        if (done) return;
      }
      return;
    }

    const decoder = typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8") : null;
    let buffer = "";

    while (true) {
      if (signal.aborted) throw new BackendAbortError();
      const { done, value } = await reader.read();
      if (done) break;
      if (value) buffer += decodeUtf8Chunk(decoder, value);

      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        const finished = yield* parseLine(line);
        if (finished) return;
        newline = buffer.indexOf("\n");
      }
    }

    if (buffer) {
      yield* parseLine(buffer);
    }
  }
}

export function getBackend(): Backend {
  const state = getState();
  if (Object.hasOwn(state.backends, state.activeBackend)) {
    return state.backends[state.activeBackend];
  }
  throw new Error("No backend configured");
}
