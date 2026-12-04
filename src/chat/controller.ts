// SPDX-License-Identifier: AGPL-3.0-or-later
// Chat / Agent mode glue for the app: saved chats, sending a message through the
// active backend, running tools with the user's confirmation.

import { chatPluginText } from "../plugins/store";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { fetch as expoFetch } from "expo/fetch";
import { makeFileStorage } from "../game/saveStorage";
import { withBusy } from "../game/runner";
import { getSettings } from "../settings/store";
import { runAgentTurn, type ToolMode } from "./agent";
import { AGENT_TOOLS, type AgentTask, agentPlusPrompt, applyTaskTool, delegationResult, isAgentTool, subAgentPrompt } from "./agentPlus";
import { chatInputBudget, getChatTransport } from "./deviceTransport";
import { cleanGroupReply, groupHistoryFor, groupMembers, groupSystemPrompt, isGroup, pickSpeakers } from "./group";
import { buildSystemPrompt, dropDanglingToolCalls, trimHistory } from "./prompt";
import { ChatManager } from "./sessions";
import { chatAvatarInstructions } from "../avatar/prompt";
import { getState } from "@waidrin/engine";
import { builtinContext } from "../game/gameTools";
import { BUILTIN_TOOLS, isBuiltin, runBuiltinTool } from "./builtinTools";
import { enabledTools, installTools, useTools } from "./toolStore";
import { executeTool, parseToolPackage, type ToolManifest, usesNetwork } from "./tools";
import { parseToolCommand } from "./toolCommands";
import { chatMemoryText } from "./memoryStore";
import { newCallId } from "./transport";
import type { CharacterCard } from "../game/types";
import type { ChatMessage, ChatSession, ToolCall } from "./types";

export const chats = new ChatManager(makeFileStorage("chats"));

export type ConfirmTool = (tool: ToolManifest, call: ToolCall) => Promise<boolean>;

const toolFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) =>
  expoFetch(url, init);

function timeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * Answers the session's last user message (or, with `speakers`, makes those characters
 * talk) and returns the new messages. Group chats run one agent turn per speaker, in
 * order, each seeing the previous replies. `onUpdate` gets the in-progress messages.
 */
export async function sendChat(
  session: ChatSession,
  confirm: ConfirmTool,
  onUpdate: (produced: ChatMessage[], streaming: string, speakerId?: string) => void,
  signal: AbortSignal,
  speakers?: CharacterCard[],
  onTasks?: (tasks: AgentTask[]) => void,
): Promise<ChatMessage[]> {
  return withBusy(async () => {
    const toolsState = useTools.getState();
    // v0.5: the built-in story-memory / lorebook tools of the loaded game are offered too.
    const builtins = session.agent && getSettings().gameTools.builtins && getState().events.length > 0 ? BUILTIN_TOOLS : [];
    // v0.6: advanced agent (planning, persistent task memory, delegation to a helper agent).
    const advanced = session.agent && session.advanced === true;
    let tasks: AgentTask[] = [...(session.tasks ?? [])];
    const tools = session.agent ? [...builtins, ...enabledTools(), ...(advanced ? AGENT_TOOLS : [])] : [];
    const extraFor = (character?: string | null) =>
      [session.systemExtra, chatMemoryText(session, character), chatPluginText(session.userName), advanced ? agentPlusPrompt(tasks) : ""].filter((x) => x.trim()).join("\n\n");
    const runTool = async (tool: ToolManifest, args: unknown, call: ToolCall): Promise<{ content: string; error?: boolean }> => {
      if (isAgentTool(tool.name)) {
        const a = (args ?? {}) as Record<string, unknown>;
        if (tool.name === "delegate") {
          const helperTools = tools.filter((t) => t.name !== "delegate");
          const produced = await runAgentTurn({
            transport: getChatTransport(),
            system: subAgentPrompt(String(a.role ?? "")),
            history: [{ id: `sub_${call.id}`, role: "user", content: String(a.task ?? "").slice(0, 4000), at: Date.now() }],
            tools: helperTools,
            mode: toolsState.toolMode === "json" ? "json" : "native",
            maxSteps: Math.min(3, toolsState.maxSteps),
            runTool,
            signal,
          });
          const answer = [...produced].reverse().find((m) => m.role === "assistant" && !m.toolCalls?.length)?.content ?? "";
          return { content: delegationResult(answer) };
        }
        const r = applyTaskTool(tasks, tool.name, a);
        tasks = r.tasks;
        onTasks?.(tasks);
        return { content: r.result, error: r.result.startsWith("ERROR") };
      }
      if (isBuiltin(tool.name)) return { content: await runBuiltinTool(tool.name, (args ?? {}) as Record<string, unknown>, builtinContext()) };
      if (usesNetwork(tool) && useTools.getState().confirmNetwork && !(await confirm(tool, call))) {
        return { content: "The user declined to run this tool.", error: true };
      }
      const content = await executeTool(tool, args, { fetch: toolFetch, locale: getSettings().uiLanguage, timeZone: timeZone() });
      return { content };
    };
    const cleanHistory = dropDanglingToolCalls(session.messages.filter((m) => !(m.role === "assistant" && m.error)));

    const runOne = async (system: string, history: ChatMessage[], update: (p: ChatMessage[], s: string) => void) => {
      const trimmed = trimHistory(history, chatInputBudget() - Math.ceil(system.length / 3));
      const run = (mode: ToolMode) =>
        runAgentTurn({ transport: getChatTransport(), system, history: trimmed, tools, mode, maxSteps: toolsState.maxSteps, runTool, onUpdate: update, signal, toolChoice: session.toolChoice });
      if (tools.length === 0 || toolsState.toolMode !== "auto") return run(toolsState.toolMode === "json" ? "json" : "native");
      try {
        return await run("native");
      } catch (e) {
        if (signal.aborted) throw e;
        // The server / model template may not support `tools`: retry with the JSON fallback.
        return run("json");
      }
    };

    const members = groupMembers(session);
    if (!isGroup(session)) {
      const system = buildSystemPrompt({ card: session.card, userName: session.userName, extra: extraFor(session.card?.name), agent: tools.length > 0, avatar: chatAvatarInstructions(session.card) });
      return runOne(system, cleanHistory, (p, s) => onUpdate(p, s, session.card?.id));
    }

    const lastUser = [...session.messages].reverse().find((m) => m.role === "user");
    const order = speakers ?? pickSpeakers(members, session.turnMode ?? "roundRobin", session.messages, lastUser?.content ?? "");
    const all: ChatMessage[] = [];
    for (const speaker of order) {
      const system = groupSystemPrompt({ speaker, members, userName: session.userName, extra: extraFor(speaker.name), agent: tools.length > 0, avatar: chatAvatarInstructions(speaker) });
      const history = groupHistoryFor(speaker.id, [...cleanHistory, ...all], session.userName, members[0]?.id);
      const tag = (ms: ChatMessage[]) => ms.map((m) => ({ ...m, speakerId: speaker.id, speakerName: speaker.name }));
      const produced = await runOne(system, history, (p, streaming) => onUpdate([...all, ...tag(p)], streaming, speaker.id));
      all.push(...tag(produced).map((m) => (m.role === "assistant" && !m.toolCalls?.length ? { ...m, content: cleanGroupReply(speaker.name, m.content) } : m)));
      onUpdate([...all], "");
    }
    return all;
  });
}

// --- v0.6.1: direct tool commands ("/calc 2+2") -------------------------------------

/** Tools the user can run directly in this chat (agent tools excluded). */
export function chatCommandTools(session: ChatSession): ToolManifest[] {
  const builtins = getSettings().gameTools.builtins && getState().events.length > 0 ? BUILTIN_TOOLS : [];
  return session.agent ? [...builtins, ...enabledTools()] : [];
}

/**
 * Runs a typed tool command without the model. Returns the messages to append
 * (the call, its result and a visible answer with the result), or null when the text is
 * not a command for an enabled tool.
 */
export async function runChatToolCommand(session: ChatSession, input: string, confirm: ConfirmTool): Promise<ChatMessage[] | null> {
  const cmd = parseToolCommand(input, chatCommandTools(session), getSettings().uiLanguage);
  if (!cmd) return null;
  const call: ToolCall = { id: newCallId(), name: cmd.tool.name, arguments: JSON.stringify(cmd.args) };
  let content: string;
  let error = false;
  try {
    if (isBuiltin(cmd.tool.name)) content = await runBuiltinTool(cmd.tool.name, cmd.args, builtinContext());
    else if (usesNetwork(cmd.tool) && useTools.getState().confirmNetwork && !(await confirm(cmd.tool, call))) {
      content = "The user declined to run this tool.";
      error = true;
    } else content = await executeTool(cmd.tool, cmd.args, { fetch: toolFetch, locale: getSettings().uiLanguage, timeZone: timeZone() });
  } catch (e) {
    content = `ERROR: ${e instanceof Error ? e.message : String(e)}`;
    error = true;
  }
  const now = Date.now();
  const id = (n: number) => `cmd_${now.toString(36)}_${n}`;
  return [
    { id: id(1), role: "assistant", content: "", toolCalls: [call], at: now },
    { id: id(2), role: "tool", content, toolCallId: call.id, toolName: call.name, error, at: now },
    { id: id(3), role: "assistant", content: `🔧 ${cmd.tool.title || cmd.tool.name}: ${content.slice(0, 2000)}`, at: now },
  ];
}

// --- Importing tools ---------------------------------------------------------------

export async function importToolsFromFile(): Promise<ToolManifest[] | null> {
  const result = await DocumentPicker.getDocumentAsync({
    copyToCacheDirectory: true,
    type: ["application/json", "text/plain", "application/octet-stream", "*/*"],
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  try {
    const manifests = parseToolPackage(await FileSystem.readAsStringAsync(asset.uri));
    installTools(manifests, `file:${asset.name ?? "tool.json"}`);
    return manifests;
  } finally {
    FileSystem.deleteAsync(asset.uri, { idempotent: true }).catch(() => undefined);
  }
}

export async function importToolsFromUrl(url: string): Promise<ToolManifest[]> {
  const clean = url.trim();
  if (!/^https?:\/\//i.test(clean)) throw new Error("URL must start with http:// or https://");
  const response = await expoFetch(clean, { headers: { Accept: "application/json, text/plain" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const manifests = parseToolPackage(await response.text());
  installTools(manifests, clean);
  return manifests;
}

/** Example tools shipped in the repo (tools/*.json), installed only on request. */
export function bundledExamples(): { file: string; data: unknown }[] {
  return [
    { file: "calculator.json", data: require("../../tools/calculator.json") },
    { file: "datetime.json", data: require("../../tools/datetime.json") },
    { file: "fetch-url.json", data: require("../../tools/fetch-url.json") },
    { file: "wikipedia.json", data: require("../../tools/wikipedia.json") },
  ];
}

export function installExample(file: string): ToolManifest[] {
  const example = bundledExamples().find((e) => e.file === file);
  if (!example) throw new Error("Unknown example");
  const manifests = parseToolPackage(example.data);
  installTools(manifests, `example:${file}`, true); // bundled, reviewed code: enabled
  return manifests;
}
