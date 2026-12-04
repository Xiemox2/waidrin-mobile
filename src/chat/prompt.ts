// SPDX-License-Identifier: AGPL-3.0-or-later
// System prompt and history trimming for Chat / Agent mode (pure).

import { fillPlaceholders } from "../game/cards";
import { approxTokens } from "../game/text";
import type { CharacterCard } from "../game/types";
import type { ChatMessage } from "./types";

export function buildSystemPrompt(opts: { card: CharacterCard | null; userName: string; extra: string; agent: boolean; avatar?: string }): string {
  const parts: string[] = [];
  const { card, userName } = opts;
  if (card) {
    const fill = (t: string) => fillPlaceholders(t, card.name, userName);
    parts.push(`You are ${card.name}. Stay in character and write only ${card.name}'s replies to ${userName}.`);
    if (card.description.trim()) parts.push(fill(card.description.trim()));
    if (card.personality.trim()) parts.push(`Personality: ${fill(card.personality.trim())}`);
    if (card.scenario.trim()) parts.push(`Scenario: ${fill(card.scenario.trim())}`);
  } else {
    parts.push(`You are a helpful, concise assistant. The user's name is ${userName}.`);
  }
  if (opts.agent) parts.push("You can use the available tools when they help; after using them, answer with the result.");
  parts.push("Reply in the same language the user writes in.");
  if (opts.avatar?.trim()) parts.push(opts.avatar.trim());
  if (opts.extra.trim()) parts.push(opts.extra.trim());
  return parts.join("\n\n");
}

/** Greeting from the card (first message), if any. */
export function cardGreeting(card: CharacterCard | null, userName: string): string {
  if (!card?.firstMessage.trim()) return "";
  return fillPlaceholders(card.firstMessage.trim(), card.name, userName);
}

function messageTokens(m: ChatMessage): number {
  return approxTokens(m.content) + (m.toolCalls ?? []).reduce((n, c) => n + approxTokens(c.name + c.arguments), 0) + 4;
}

/**
 * Keeps the newest messages that fit in `budget` tokens. Never starts with a tool
 * result (its assistant tool call would be missing) and always keeps the last message.
 */
export function trimHistory(messages: ChatMessage[], budget: number): ChatMessage[] {
  const kept: ChatMessage[] = [];
  let used = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const cost = messageTokens(messages[i]);
    if (kept.length > 0 && used + cost > budget) break;
    kept.unshift(messages[i]);
    used += cost;
  }
  while (kept.length > 1 && kept[0].role === "tool") kept.shift();
  return kept;
}

/**
 * Removes assistant tool calls without all their results (e.g. a stopped turn) and tool
 * results whose call is gone, so the history is always valid for the OpenAI format.
 */
export function dropDanglingToolCalls(messages: ChatMessage[]): ChatMessage[] {
  const resultIds = new Set(messages.filter((m) => m.role === "tool").map((m) => m.toolCallId));
  const kept = messages.filter((m) => m.role !== "assistant" || !m.toolCalls?.length || m.toolCalls.every((c) => resultIds.has(c.id)));
  const callIds = new Set(kept.flatMap((m) => (m.toolCalls ?? []).map((c) => c.id)));
  return kept.filter((m) => m.role !== "tool" || callIds.has(m.toolCallId ?? ""));
}
