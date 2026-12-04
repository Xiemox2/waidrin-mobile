// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 tools in game mode: before each narration a short "research" step lets the model
// call the built-in tools (story memory, lorebook) and optionally the installed ones; its
// notes go into the narration prompt. Network tools run only if confirmation is off.

import { stripAvatarTags } from "../avatar/tags";
import { getState } from "@waidrin/engine";
import { fetch as expoFetch } from "expo/fetch";
import { runAgentTurn, type ToolMode } from "../chat/agent";
import { BUILTIN_TOOLS, cleanResearchNotes, isBuiltin, researchSystemPrompt, runBuiltinTool } from "../chat/builtinTools";
import { getChatTransport } from "../chat/deviceTransport";
import { enabledTools, useTools } from "../chat/toolStore";
import { executeTool, type ToolManifest, usesNetwork } from "../chat/tools";
import { searchMemory } from "../rag/service";
import { getSettings } from "../settings/store";
import { gameToolsOn } from "../chat/toolsGate";
import { getExtras } from "./store";

export function builtinContext() {
  return {
    lorebook: getExtras().lorebook,
    events: getState().events,
    searchMemory: getSettings().rag.enabled ? async (q: string) => (await searchMemory(q, { skipRecent: false, budget: 700 })).text : null,
  };
}

/** Runs a built-in or installed tool for an agent loop (shared with Chat / Agent mode). */
export async function runAnyTool(tool: ToolManifest, args: unknown, allowNetwork: boolean): Promise<{ content: string; error?: boolean }> {
  if (isBuiltin(tool.name)) return { content: await runBuiltinTool(tool.name, (args ?? {}) as Record<string, unknown>, builtinContext()) };
  if (usesNetwork(tool) && !allowNetwork) return { content: "This tool needs the user's confirmation and cannot run here.", error: true };
  return { content: await executeTool(tool, args, { fetch: (u, i) => expoFetch(u, i), locale: getSettings().uiLanguage }) };
}

// v0.6.1: results of direct tool commands typed in the game ("/wiki Mérida"); they go into
// the next narration prompt together with (or instead of) the research notes.
let pendingCommandNotes: string[] = [];

export function addCommandNote(note: string): void {
  pendingCommandNotes = [...pendingCommandNotes, note].slice(-4);
}

export function hasCommandNotes(): boolean {
  return pendingCommandNotes.length > 0;
}

function takeCommandNotes(): string {
  const notes = pendingCommandNotes.join("\n\n");
  pendingCommandNotes = [];
  return notes;
}

/** Tools a direct command can run in the game (built-ins + enabled installed tools). */
export function gameCommandTools(): ToolManifest[] {
  return [...BUILTIN_TOOLS, ...enabledTools()];
}

/** The research step (plus any pending tool-command results). */
export async function researchBeforeNarration(action: string, signal: AbortSignal): Promise<string> {
  const commands = takeCommandNotes();
  let research = "";
  try {
    research = await researchStep(action, signal);
  } catch (e) {
    if (!commands) throw e;
  }
  return [commands, research].filter(Boolean).join("\n\n");
}

/** The research step. Returns notes for the narration prompt ("" if none / failed). */
async function researchStep(action: string, signal: AbortSignal): Promise<string> {
  const s = getSettings().gameTools;
  if (!gameToolsOn(getExtras().toolsEnabled)) return "";
  const tools = [...(s.builtins ? BUILTIN_TOOLS : []), ...(s.installed ? enabledTools() : [])];
  if (tools.length === 0) return "";
  const state = getState();
  const last = [...state.events].reverse().find((e) => e.type === "narration");
  const user = `${last && last.type === "narration" ? `Last part of the story:\n${stripAvatarTags(last.text).slice(-800)}\n\n` : ""}Player's action: ${action}`;
  const toolsState = useTools.getState();
  const run = (mode: ToolMode) =>
    runAgentTurn({
      transport: getChatTransport(),
      system: researchSystemPrompt(state.protagonist.name),
      history: [{ id: "u", role: "user", content: user, at: Date.now() }],
      tools,
      mode,
      maxSteps: Math.max(1, s.maxSteps),
      runTool: (tool, args) => runAnyTool(tool, args, !toolsState.confirmNetwork),
      signal,
      toolChoice: s.toolChoice,
    });
  let produced: Awaited<ReturnType<typeof run>>;
  if (toolsState.toolMode === "auto") {
    try {
      produced = await run("native");
    } catch (e) {
      if (signal.aborted) throw e;
      produced = await run("json");
    }
  } else produced = await run(toolsState.toolMode === "json" ? "json" : "native");
  const final = [...produced].reverse().find((m) => m.role === "assistant" && !m.toolCalls?.length);
  const used = produced.some((m) => m.role === "tool");
  return used ? cleanResearchNotes(final?.content ?? "") : "";
}
