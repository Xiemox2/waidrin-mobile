// SPDX-License-Identifier: AGPL-3.0-or-later
// Chat / Agent mode glue for the app: saved chats, sending a message through the
// active backend, running tools with the user's confirmation.

import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { fetch as expoFetch } from "expo/fetch";
import { makeFileStorage } from "../game/saveStorage";
import { withBusy } from "../game/runner";
import { getSettings } from "../settings/store";
import { runAgentTurn, type ToolMode } from "./agent";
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
): Promise<ChatMessage[]> {
  return withBusy(async () => {
    const toolsState = useTools.getState();
    // v0.5: the built-in story-memory / lorebook tools of the loaded game are offered too.
    const builtins = session.agent && getSettings().gameTools.builtins && getState().events.length > 0 ? BUILTIN_TOOLS : [];
    const tools = session.agent ? [...builtins, ...enabledTools()] : [];
    const runTool = async (tool: ToolManifest, args: unknown, call: ToolCall) => {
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
        runAgentTurn({ transport: getChatTransport(), system, history: trimmed, tools, mode, maxSteps: toolsState.maxSteps, runTool, onUpdate: update, signal });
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
      const system = buildSystemPrompt({ card: session.card, userName: session.userName, extra: session.systemExtra, agent: tools.length > 0, avatar: chatAvatarInstructions(session.card) });
      return runOne(system, cleanHistory, (p, s) => onUpdate(p, s, session.card?.id));
    }

    const lastUser = [...session.messages].reverse().find((m) => m.role === "user");
    const order = speakers ?? pickSpeakers(members, session.turnMode ?? "roundRobin", session.messages, lastUser?.content ?? "");
    const all: ChatMessage[] = [];
    for (const speaker of order) {
      const system = groupSystemPrompt({ speaker, members, userName: session.userName, extra: session.systemExtra, agent: tools.length > 0, avatar: chatAvatarInstructions(speaker) });
      const history = groupHistoryFor(speaker.id, [...cleanHistory, ...all], session.userName, members[0]?.id);
      const tag = (ms: ChatMessage[]) => ms.map((m) => ({ ...m, speakerId: speaker.id, speakerName: speaker.name }));
      const produced = await runOne(system, history, (p, streaming) => onUpdate([...all, ...tag(p)], streaming, speaker.id));
      all.push(...tag(produced).map((m) => (m.role === "assistant" && !m.toolCalls?.length ? { ...m, content: cleanGroupReply(speaker.name, m.content) } : m)));
      onUpdate([...all], "");
    }
    return all;
  });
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
