// SPDX-License-Identifier: AGPL-3.0-or-later
// Chat transports: OpenAI-compatible HTTP (API / LAN, with `tools` + streaming
// tool-call deltas). The on-device (llama.rn) transport lives in deviceTransport.ts.

import { openAIToolChoice } from "./toolCommands";
import { type FetchLike, type OpenAICompatibleSettings, stripThinking } from "@waidrin/engine";
import type { ToolCall } from "./types";

export interface WireMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
  name?: string;
}

export interface CompletionRequest {
  messages: WireMessage[];
  /** OpenAI-style tools (native tool calling). */
  tools?: unknown[];
  /** JSON schema to constrain the answer (JSON tool-calling fallback). */
  jsonSchema?: Record<string, unknown>;
  /** v0.6.1: "auto" (default), "required" or { name } (see toolCommands.ts). */
  toolChoice?: import("./toolCommands").ToolChoice;
}

export interface CompletionResult {
  content: string;
  toolCalls: ToolCall[];
}

export interface ChatTransport {
  /** `onText` receives the whole visible text so far. */
  complete(request: CompletionRequest, onText: (text: string) => void, signal: AbortSignal): Promise<CompletionResult>;
}

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

let callCounter = 0;
export const newCallId = () => `call_${Date.now().toString(36)}_${(callCounter++).toString(36)}`;

/** Hides a `<think>` block that is still open while streaming. */
export function visibleText(raw: string): string {
  const open = raw.lastIndexOf("<think>");
  const close = raw.lastIndexOf("</think>");
  if (open >= 0 && close < open) return stripThinking(raw.slice(0, open));
  return stripThinking(raw);
}

export class OpenAIChatTransport implements ChatTransport {
  constructor(
    private readonly getSettings: () => OpenAICompatibleSettings,
    private readonly fetchImpl: FetchLike,
  ) {}

  async complete(request: CompletionRequest, onText: (text: string) => void, signal: AbortSignal): Promise<CompletionResult> {
    const s = this.getSettings();
    const body: Record<string, unknown> = {
      model: s.model,
      stream: true,
      messages: request.messages,
      ...s.narrationParams,
    };
    if (s.tokenLimitParam !== "max_completion_tokens") body.max_tokens = s.maxTokens;
    if (s.tokenLimitParam !== "max_tokens") body.max_completion_tokens = s.maxTokens;
    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools;
      body.tool_choice = openAIToolChoice(request.toolChoice);
    }
    if (request.jsonSchema) {
      body.response_format =
        s.structuredMode === "json_schema"
          ? { type: "json_schema", json_schema: { name: "agent_step", strict: false, schema: request.jsonSchema } }
          : s.structuredMode === "json_object"
            ? { type: "json_object" }
            : undefined;
    }
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "text/event-stream", ...(s.extraHeaders ?? {}) };
    if (s.apiKey) headers.Authorization = `Bearer ${s.apiKey}`;

    const response = await this.fetchImpl(joinUrl(s.baseUrl, "chat/completions"), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal,
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`HTTP ${response.status}: ${text.slice(0, 500)}`);
    }

    let raw = "";
    const calls: { id?: string; name: string; arguments: string }[] = [];

    const handleChunk = (chunk: {
      choices?: {
        delta?: { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] };
        message?: { content?: string | null; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] };
      }[];
    }) => {
      const choice = chunk.choices?.[0];
      if (!choice) return;
      const delta = choice.delta ?? choice.message;
      if (!delta) return;
      if (delta.content) {
        raw += delta.content;
        onText(visibleText(raw));
      }
      for (const [i, tc] of (delta.tool_calls ?? []).entries()) {
        const index = "index" in tc && typeof tc.index === "number" ? tc.index : i;
        calls[index] ??= { name: "", arguments: "" };
        if (tc.id) calls[index].id = tc.id;
        if (tc.function?.name) calls[index].name += tc.function.name;
        if (tc.function?.arguments) calls[index].arguments += tc.function.arguments;
      }
    };

    const handleLine = (line: string): boolean => {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) return false;
      const data = trimmed.slice(5).trim();
      if (data === "[DONE]") return true;
      try {
        handleChunk(JSON.parse(data));
      } catch {
        // ignore keep-alives / partial garbage
      }
      return false;
    };

    const reader = response.body?.getReader?.();
    if (!reader) {
      const text = await response.text();
      if (text.trim().startsWith("{")) {
        handleChunk(JSON.parse(text)); // server ignored stream: true
      } else {
        for (const line of text.split("\n")) if (handleLine(line)) break;
      }
    } else {
      const decoder = typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8") : null;
      let buffer = "";
      let done = false;
      while (!done) {
        const { done: finished, value } = await reader.read();
        if (finished) break;
        if (value) {
          if (decoder) buffer += decoder.decode(value, { stream: true });
          else for (let i = 0; i < value.length; i++) buffer += String.fromCharCode(value[i]); // ASCII-only fallback
        }
        let nl = buffer.indexOf("\n");
        while (nl >= 0) {
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          if (handleLine(line)) {
            done = true;
            break;
          }
          nl = buffer.indexOf("\n");
        }
      }
      if (!done && buffer.trim()) {
        if (buffer.trim().startsWith("{")) handleChunk(JSON.parse(buffer));
        else handleLine(buffer);
      }
    }

    return {
      content: stripThinking(raw),
      toolCalls: calls
        .filter((c) => c?.name)
        .map((c) => ({ id: c.id || newCallId(), name: c.name, arguments: c.arguments || "{}" })),
    };
  }
}
