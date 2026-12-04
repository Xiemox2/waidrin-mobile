// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1 persistent Chat / Agent memory: storage (AsyncStorage) and the extraction step.

import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { getSettings } from "../settings/store";
import { getChatTransport } from "./deviceTransport";
import {
  addFacts,
  applyExtraction,
  type ChatMemoryData,
  cleanFact,
  DEFAULT_CHAT_MEMORY_SETTINGS,
  EXTRACTION_SCHEMA,
  emptyChatMemory,
  extractionDue,
  extractionPrompt,
  foldKey,
  type MemoryFact,
  mergeChatMemory,
  memoryPrompt,
  parseExtraction,
} from "./memory";
import type { ChatSession } from "./types";

interface ChatMemoryState {
  data: ChatMemoryData;
  /** chat id → number of messages already processed. */
  cursors: Record<string, number>;
  lastError: string;
}

export const useChatMemory = create<ChatMemoryState>()(
  persist(() => ({ data: emptyChatMemory(), cursors: {} as Record<string, number>, lastError: "" }), {
    name: "waidrin-mobile-chat-memory",
    version: 1,
    storage: createJSONStorage(() => AsyncStorage),
  }),
);

export const chatMemorySettings = () => ({ ...DEFAULT_CHAT_MEMORY_SETTINGS, ...(getSettings().chatMemory ?? {}) });

const setData = (fn: (d: ChatMemoryData) => ChatMemoryData) => useChatMemory.setState((s) => ({ data: fn(s.data) }));

/** null = the user list; otherwise a character key. */
type Scope = string | null;

function mapList(d: ChatMemoryData, scope: Scope, fn: (l: MemoryFact[]) => MemoryFact[]): ChatMemoryData {
  if (scope === null) return { ...d, user: fn(d.user) };
  const c = d.characters[scope];
  if (!c) return d;
  return { ...d, characters: { ...d.characters, [scope]: { ...c, facts: fn(c.facts) } } };
}

export function addManualFact(scope: Scope, text: string, characterName?: string): void {
  setData((d) => {
    if (scope !== null && !d.characters[scope]) d = { ...d, characters: { ...d.characters, [scope]: { name: characterName ?? scope, facts: [] } } };
    return mapList(d, scope, (l) => addFacts(l, [text], "", Date.now()).facts);
  });
}
export const editFact = (scope: Scope, id: string, text: string) =>
  setData((d) => mapList(d, scope, (l) => l.map((f) => (f.id === id ? { ...f, text: cleanFact(text) || f.text } : f))));
export const deleteFact = (scope: Scope, id: string) => setData((d) => mapList(d, scope, (l) => l.filter((f) => f.id !== id)));
export const togglePin = (scope: Scope, id: string) => setData((d) => mapList(d, scope, (l) => l.map((f) => (f.id === id ? { ...f, pinned: !f.pinned } : f))));
export const forgetCharacter = (key: string) =>
  setData((d) => {
    const { [key]: _gone, ...rest } = d.characters;
    return { ...d, characters: rest };
  });
export const forgetAll = () => useChatMemory.setState({ data: emptyChatMemory(), cursors: {} });
export const mergeImportedChatMemory = (theirs: unknown) => setData((d) => mergeChatMemory(d, theirs));

/** The memory block for a chat's system prompt ("" when off / empty). */
export function chatMemoryText(session: ChatSession, character: string | null | undefined): string {
  const s = chatMemorySettings();
  if (!s.enabled) return "";
  const context = session.messages
    .slice(-6)
    .map((m) => m.content)
    .join("\n");
  return memoryPrompt(useChatMemory.getState().data, { userName: session.userName, character, context, budget: s.budget });
}

const running = new Set<string>();

/**
 * Extracts facts from the chat's new messages. `force` = ignore the "every N" rule (end of
 * chat / "remember now"). Returns how many facts were added (0 if nothing ran).
 */
export async function extractChatMemory(session: ChatSession, force = false, signal: AbortSignal = new AbortController().signal): Promise<number> {
  const s = chatMemorySettings();
  if (!s.enabled || session.noMemory || running.has(session.id)) return 0;
  if (!force && !s.autoExtract) return 0;
  const msgs = session.messages.filter((m) => (m.role === "user" || (m.role === "assistant" && !m.toolCalls?.length)) && !m.error && m.content.trim());
  const cursor = Math.min(useChatMemory.getState().cursors[session.id] ?? 0, msgs.length);
  const fresh = msgs.slice(cursor);
  if (fresh.length < 2 || (!force && !extractionDue(fresh.length, s.every))) return 0;
  running.add(session.id);
  try {
    const character = session.card?.name ?? null;
    const transcript = fresh
      .slice(-12)
      .map((m) => `${m.role === "user" ? session.userName || "User" : m.speakerName || character || "Assistant"}: ${m.content.replace(/\s+/g, " ").slice(0, 300)}`)
      .join("\n");
    const mem = useChatMemory.getState().data;
    const known = [...mem.user, ...(character ? (mem.characters[foldKey(character)]?.facts ?? []) : [])].map((f) => f.text);
    const prompt = extractionPrompt({ userName: session.userName, character, transcript, known });
    const result = await getChatTransport().complete(
      {
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
        jsonSchema: EXTRACTION_SCHEMA,
      },
      () => undefined,
      signal,
    );
    const parsed = parseExtraction(result.content);
    const applied = applyExtraction(useChatMemory.getState().data, parsed, { character, chatId: session.id, now: Date.now() });
    useChatMemory.setState((st) => ({ data: applied.memory, cursors: { ...st.cursors, [session.id]: msgs.length }, lastError: "" }));
    return applied.added;
  } catch (e) {
    useChatMemory.setState({ lastError: e instanceof Error ? e.message : String(e) });
    return 0;
  } finally {
    running.delete(session.id);
  }
}
