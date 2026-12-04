// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1: forcing tools and direct tool commands.
// - ToolChoice: "auto" (the model decides), "required" (it must call a tool on its first
//   step) or { name } (it must call that tool). Native mode maps this to OpenAI's
//   `tool_choice`; JSON mode (and models without tool calling) uses a schema that only
//   allows a call, plus an instruction.
// - "/calc 2+2", "/wiki Mérida": the user runs a tool directly, without the model.

import type { ToolManifest } from "./tools";

export type ToolChoice = "auto" | "required" | { name: string };

export function isForced(choice: ToolChoice | undefined): boolean {
  return choice !== undefined && choice !== "auto";
}

/** Tools offered on a forced step ({name} keeps only that tool, if it is enabled). */
export function toolsForChoice(tools: ToolManifest[], choice: ToolChoice | undefined): ToolManifest[] {
  if (choice && typeof choice === "object") {
    const only = tools.filter((t) => t.name === choice.name);
    return only.length ? only : tools;
  }
  return tools;
}

/** OpenAI `tool_choice` value. */
export function openAIToolChoice(choice: ToolChoice | undefined): unknown {
  if (!choice || choice === "auto") return "auto";
  if (choice === "required") return "required";
  return { type: "function", function: { name: choice.name } };
}

/** JSON-mode schema for a forced step: the only possible action is a call. */
export function forcedJsonSchema(tools: ToolManifest[]): Record<string, unknown> {
  return {
    type: "object",
    properties: {
      action: { type: "string", enum: ["call_tool"] },
      tool: { type: "string", enum: tools.map((t) => t.name) },
      arguments: { type: "object" },
    },
    required: ["action", "tool", "arguments"],
  };
}

export function forcedInstruction(tools: ToolManifest[]): string {
  return tools.length === 1
    ? `You MUST call the tool "${tools[0].name}" now, before answering.`
    : `You MUST call one of the tools now, before answering.`;
}

/** Short aliases for the bundled example tools. */
export const TOOL_ALIASES: Record<string, string> = {
  calc: "calculator",
  wiki: "wikipedia_summary",
  wikipedia: "wikipedia_summary",
  date: "datetime",
  time: "datetime",
  hora: "datetime",
  fecha: "datetime",
  fetch: "fetch_url",
  url: "fetch_url",
};

/** Finds the tool for a command word: exact name, alias, then a unique prefix. */
export function findToolForCommand(word: string, tools: ToolManifest[]): ToolManifest | undefined {
  const w = word.toLowerCase();
  const exact = tools.find((t) => t.name.toLowerCase() === w);
  if (exact) return exact;
  const alias = TOOL_ALIASES[w];
  if (alias) {
    const a = tools.find((t) => t.name === alias || t.name.startsWith(alias));
    if (a) return a;
  }
  const prefix = tools.filter((t) => t.name.toLowerCase().startsWith(w));
  return prefix.length === 1 ? prefix[0] : undefined;
}

interface JsonProp {
  type?: string;
  default?: unknown;
  enum?: unknown[];
}

/**
 * Builds the arguments from the text after the command: a JSON object is used as is;
 * otherwise the text goes to the first required string parameter, and the other
 * required ones get their default / first enum value (a "lang" parameter gets the UI language).
 */
export function argsFromText(tool: ToolManifest, text: string, locale: string): Record<string, unknown> {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      // not JSON: treated as plain text
    }
  }
  const params = (tool.parameters ?? {}) as { properties?: Record<string, JsonProp>; required?: string[] };
  const props = params.properties ?? {};
  const names = Object.keys(props);
  const required = (params.required ?? []).filter((n) => n in props);
  const isLang = (n: string) => /^(lang|language|locale)$/i.test(n);
  const main =
    [...required, ...names].find((n) => (props[n].type ?? "string") === "string" && !isLang(n) && !props[n].enum) ?? names[0];
  const out: Record<string, unknown> = {};
  if (main) out[main] = props[main]?.type === "number" || props[main]?.type === "integer" ? Number(trimmed) : trimmed;
  for (const n of required) {
    if (n in out) continue;
    const p = props[n];
    if (p.default !== undefined) out[n] = p.default;
    else if (isLang(n)) out[n] = (locale || "en").slice(0, 2);
    else if (p.enum?.length) out[n] = p.enum[0];
  }
  return out;
}

export interface ToolCommand {
  tool: ToolManifest;
  args: Record<string, unknown>;
  /** The command as typed (for the chat log). */
  text: string;
}

/** "/calc 2+2" → the calculator call; null when the text is not a tool command. */
export function parseToolCommand(input: string, tools: ToolManifest[], locale: string): ToolCommand | null {
  const m = /^\/([A-Za-z0-9_-]+)(?:\s+([\s\S]*))?$/.exec(input.trim());
  if (!m) return null;
  const tool = findToolForCommand(m[1], tools);
  if (!tool) return null;
  return { tool, args: argsFromText(tool, m[2] ?? "", locale), text: input.trim() };
}

/** Text injected into the context after a direct tool command. */
export function toolCommandNote(tool: ToolManifest, result: string, error = false): string {
  return `${error ? "TOOL ERROR" : "TOOL RESULT"} (${tool.name}, run by the user):\n${result.slice(0, 4000)}`;
}
