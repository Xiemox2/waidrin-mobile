// SPDX-License-Identifier: AGPL-3.0-or-later
// Agent loop: send the conversation, run the tools the model calls, feed the results
// back, repeat until the model answers (or the step limit is hit).
// - "native": OpenAI-style `tools` / `tool_calls` (API, LAN servers, llama.rn with Jinja).
// - "json": fallback for models/servers without tool calling; every reply is a JSON
//   object constrained by a schema: {"action":"call_tool","tool":…,"arguments":{…}}
//   or {"action":"respond","response":"…"}.

import { parseJsonLoose } from "@waidrin/engine";
import { forcedInstruction, forcedJsonSchema, isForced, type ToolChoice, toolsForChoice } from "./toolCommands";
import { type ToolManifest, toOpenAITools } from "./tools";
import { type ChatTransport, newCallId, type WireMessage } from "./transport";
import type { ChatMessage, ToolCall } from "./types";

export type ToolMode = "native" | "json";

export interface AgentOptions {
  transport: ChatTransport;
  system: string;
  /** Conversation so far, ending with the new user message. */
  history: ChatMessage[];
  /** Enabled tools (empty = plain chat). */
  tools: ToolManifest[];
  mode: ToolMode;
  maxSteps: number;
  /** Runs a tool (confirmation, network, errors are handled by the caller). Returns text for the model. */
  runTool: (tool: ToolManifest, args: unknown, call: ToolCall) => Promise<{ content: string; error?: boolean }>;
  /** Called with the messages produced so far in this turn, and the text being streamed. */
  onUpdate?: (produced: ChatMessage[], streaming: string) => void;
  signal: AbortSignal;
  makeId?: () => string;
  /** v0.6.1: force a tool call on the first step ("auto" = the model decides). */
  toolChoice?: ToolChoice;
}

let idCounter = 0;
const defaultId = () => `m_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;

export function jsonModeSchema(tools: ToolManifest[]): Record<string, unknown> {
  return {
    type: "object",
    properties: {
      action: { type: "string", enum: ["respond", "call_tool"] },
      response: { type: "string" },
      tool: { type: "string", enum: tools.map((t) => t.name) },
      arguments: { type: "object" },
    },
    required: ["action"],
  };
}

export function jsonModeInstructions(tools: ToolManifest[]): string {
  const list = tools
    .map((t) => `- ${t.name}: ${t.description}\n  parameters (JSON schema): ${JSON.stringify(t.parameters)}`)
    .join("\n");
  return `You can use these tools:
${list}

Always reply with a single JSON object and nothing else:
- to use a tool: {"action": "call_tool", "tool": "<tool name>", "arguments": {...}}
- to answer the user: {"action": "respond", "response": "<your reply>"}
After a tool runs you will receive its result in a message starting with "TOOL RESULT". Use tools only when they help.`;
}

/** Converts stored messages to the wire format of the chosen mode. */
export function toWire(system: string, history: ChatMessage[], mode: ToolMode): WireMessage[] {
  const out: WireMessage[] = [{ role: "system", content: system }];
  for (const m of history) {
    if (m.role === "user") out.push({ role: "user", content: m.content });
    else if (m.role === "assistant") {
      if (m.toolCalls?.length) {
        if (mode === "native") {
          out.push({
            role: "assistant",
            content: m.content,
            tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments } })),
          });
        } else {
          for (const c of m.toolCalls) {
            out.push({ role: "assistant", content: JSON.stringify({ action: "call_tool", tool: c.name, arguments: safeParse(c.arguments) }) });
          }
        }
      } else {
        out.push({
          role: "assistant",
          content: mode === "json" ? JSON.stringify({ action: "respond", response: m.content }) : m.content,
        });
      }
    } else if (m.role === "tool") {
      if (mode === "native") out.push({ role: "tool", tool_call_id: m.toolCallId ?? "", name: m.toolName, content: m.content });
      else out.push({ role: "user", content: `TOOL RESULT (${m.toolName ?? "tool"}):\n${m.content}` });
    }
  }
  return out;
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return {};
  }
}

/** Runs one user turn. Returns the new messages (tool calls, tool results, final answer). */
export async function runAgentTurn(o: AgentOptions): Promise<ChatMessage[]> {
  const makeId = o.makeId ?? defaultId;
  const produced: ChatMessage[] = [];
  const useTools = o.tools.length > 0;
  const system = useTools && o.mode === "json" ? `${o.system}\n\n${jsonModeInstructions(o.tools)}` : o.system;
  const byName = new Map(o.tools.map((t) => [t.name, t]));

  for (let step = 0; ; step++) {
    if (o.signal.aborted) throw Object.assign(new Error("Aborted"), { name: "AbortError" });
    const toolsAllowed = useTools && step < o.maxSteps;
    // v0.6.1: a forced choice applies to the first step only (then the model answers normally).
    const forced = toolsAllowed && step === 0 && isForced(o.toolChoice);
    const stepTools = forced ? toolsForChoice(o.tools, o.toolChoice) : o.tools;
    const wire = toWire(
      forced
        ? `${system}\n\n${forcedInstruction(stepTools)}`
        : toolsAllowed || !useTools
          ? system
          : `${system}\n\nDo not use any more tools; answer the user now.`,
      [...o.history, ...produced],
      useTools ? o.mode : "native",
    );
    const jsonMode = toolsAllowed && o.mode === "json";
    const result = await o.transport.complete(
      {
        messages: wire,
        tools: toolsAllowed && o.mode === "native" ? toOpenAITools(stepTools) : undefined,
        jsonSchema: jsonMode ? (forced ? forcedJsonSchema(stepTools) : jsonModeSchema(o.tools)) : undefined,
        toolChoice: forced && o.mode === "native" ? o.toolChoice : undefined,
      },
      (text) => o.onUpdate?.(produced, jsonMode ? "" : text),
      o.signal,
    );

    let calls = result.toolCalls;
    let content = result.content;
    if (jsonMode) {
      const parsed = parseJsonLoose(result.content) as Record<string, unknown> | string;
      if (parsed && typeof parsed === "object" && parsed.action === "call_tool" && typeof parsed.tool === "string") {
        calls = [{ id: newCallId(), name: parsed.tool, arguments: JSON.stringify(parsed.arguments ?? {}) }];
        content = "";
      } else {
        calls = [];
        content =
          parsed && typeof parsed === "object" && typeof parsed.response === "string" ? parsed.response : String(result.content);
      }
    } else if (!toolsAllowed) {
      calls = [];
    }

    if (calls.length === 0) {
      produced.push({ id: makeId(), role: "assistant", content: content.trim(), at: Date.now() });
      o.onUpdate?.(produced, "");
      return produced;
    }

    produced.push({ id: makeId(), role: "assistant", content: content.trim(), toolCalls: calls, at: Date.now() });
    o.onUpdate?.(produced, "");
    for (const call of calls) {
      const tool = byName.get(call.name);
      let outcome: { content: string; error?: boolean };
      if (!tool) {
        outcome = { content: `ERROR: unknown tool "${call.name}"`, error: true };
      } else {
        let args: unknown;
        try {
          args = JSON.parse(call.arguments || "{}");
        } catch {
          args = undefined;
        }
        outcome =
          args === undefined
            ? { content: "ERROR: the arguments are not valid JSON", error: true }
            : await o.runTool(tool, args, call).catch((e: unknown) => ({
                content: `ERROR: ${e instanceof Error ? e.message : String(e)}`,
                error: true,
              }));
      }
      produced.push({
        id: makeId(),
        role: "tool",
        content: outcome.content,
        toolCallId: call.id,
        toolName: call.name,
        error: outcome.error,
        at: Date.now(),
      });
      o.onUpdate?.(produced, "");
    }
  }
}
