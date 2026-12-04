// SPDX-License-Identifier: AGPL-3.0-or-later
// "Chat / Agent" mode (separate from the Waidrin game): types.

import type { CharacterCard } from "../game/types";

export interface ToolCall {
  id: string;
  name: string;
  /** JSON string, as in the OpenAI API. */
  arguments: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  /** Assistant messages that call tools. */
  toolCalls?: ToolCall[];
  /** Tool result messages. */
  toolCallId?: string;
  toolName?: string;
  error?: boolean;
  /** Group chats: card id / name of the character who wrote this (also on its tool messages). */
  speakerId?: string;
  speakerName?: string;
  at: number;
}

export type GroupTurnMode = "roundRobin" | "all" | "mention" | "manual";

export interface ChatSession {
  version: 1;
  /** v0.6.1: "auto" (default), "required" or { name } — see chat/toolCommands.ts. */
  toolChoice?: import("./toolCommands").ToolChoice;
  /** v0.6.1: "don't remember this chat" (no facts are extracted from it). */
  noMemory?: boolean;
  id: string;
  name: string;
  /** Snapshot of the card the chat is with (null = plain assistant). */
  card: CharacterCard | null;
  /** v0.4 group chat: several cards in one chat (when 2+, `card` is the first one). */
  members?: CharacterCard[];
  turnMode?: GroupTurnMode;
  userName: string;
  /** Extra instructions added to the system prompt (editable). */
  systemExtra: string;
  /** Use the installed (enabled) tools in this chat. */
  agent: boolean;
  /** v0.6: advanced agent (planning, task memory, delegation). Only with `agent`. */
  advanced?: boolean;
  /** v0.6: persistent task memory of the agent in this chat. */
  tasks?: import("./agentPlus").AgentTask[];
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface ChatMeta {
  id: string;
  name: string;
  cardName: string;
  /** Group chats: number of characters. */
  memberCount?: number;
  agent: boolean;
  messageCount: number;
  createdAt: number;
  updatedAt: number;
}
