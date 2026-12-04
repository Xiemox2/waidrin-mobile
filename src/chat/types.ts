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
  at: number;
}

export interface ChatSession {
  version: 1;
  id: string;
  name: string;
  /** Snapshot of the card the chat is with (null = plain assistant). */
  card: CharacterCard | null;
  userName: string;
  /** Extra instructions added to the system prompt (editable). */
  systemExtra: string;
  /** Use the installed (enabled) tools in this chat. */
  agent: boolean;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface ChatMeta {
  id: string;
  name: string;
  cardName: string;
  agent: boolean;
  messageCount: number;
  createdAt: number;
  updatedAt: number;
}
