// SPDX-License-Identifier: AGPL-3.0-or-later
// Group chats: several Character Cards in one chat, taking turns. Pure.

import { stripAvatarTags } from "../avatar/tags";
import { fillPlaceholders } from "../game/cards";
import { normalizeForMatch } from "../game/text";
import type { CharacterCard } from "../game/types";
import type { ChatMessage, ChatSession, GroupTurnMode } from "./types";

export function groupMembers(s: Pick<ChatSession, "members" | "card">): CharacterCard[] {
  if (s.members && s.members.length > 0) return s.members;
  return s.card ? [s.card] : [];
}

export function isGroup(s: Pick<ChatSession, "members" | "card">): boolean {
  return groupMembers(s).length > 1;
}

function lastSpeakerIndex(members: CharacterCard[], messages: ChatMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "assistant" && m.speakerId) {
      const idx = members.findIndex((c) => c.id === m.speakerId);
      if (idx >= 0) return idx;
    }
  }
  return -1;
}

function mentioned(members: CharacterCard[], text: string): CharacterCard[] {
  const hay = ` ${normalizeForMatch(text).replace(/[\s.,;:!?¡¿"'()[\]{}<>«»—–*_~-]+/g, " ")} `;
  return members
    .map((c) => {
      const names = [c.name, c.nickname ?? "", c.name.split(/\s+/)[0]].map((n) => normalizeForMatch(n).trim()).filter((n) => n.length >= 2);
      const pos = Math.min(...names.map((n) => hay.indexOf(` ${n} `)).filter((p) => p >= 0), Number.POSITIVE_INFINITY);
      return { c, pos };
    })
    .filter((x) => Number.isFinite(x.pos))
    .sort((a, b) => a.pos - b.pos)
    .map((x) => x.c);
}

/** Who answers the user's message, in order. "manual" → nobody (the user taps a character). */
export function pickSpeakers(members: CharacterCard[], mode: GroupTurnMode, messages: ChatMessage[], userText: string): CharacterCard[] {
  if (members.length === 0) return [];
  if (members.length === 1) return [members[0]];
  if (mode === "manual") return [];
  if (mode === "all") return [...members];
  if (mode === "mention") {
    const named = mentioned(members, userText);
    if (named.length > 0) return named;
  }
  return [members[(lastSpeakerIndex(members, messages) + 1) % members.length]];
}

export function groupSystemPrompt(opts: { speaker: CharacterCard; members: CharacterCard[]; userName: string; extra: string; agent: boolean; avatar?: string }): string {
  const { speaker, userName } = opts;
  const fill = (t: string) => fillPlaceholders(t, speaker.name, userName);
  const others = opts.members.filter((m) => m.id !== speaker.id);
  const parts = [
    `This is a group roleplay chat between ${userName} and these characters: ${opts.members.map((m) => m.name).join(", ")}.`,
    `You are ${speaker.name}. Write only ${speaker.name}'s next reply (speech and actions), in character. Never write lines for ${userName} or for the other characters, and don't start with your name.`,
  ];
  if (speaker.description.trim()) parts.push(fill(speaker.description.trim()));
  if (speaker.personality.trim()) parts.push(`Personality: ${fill(speaker.personality.trim())}`);
  if (speaker.scenario.trim()) parts.push(`Scenario: ${fill(speaker.scenario.trim())}`);
  if (others.length > 0) {
    parts.push(
      `The other characters:\n${others.map((o) => `- ${o.name}: ${fillPlaceholders(o.description, o.name, userName).replace(/\s+/g, " ").slice(0, 300)}`).join("\n")}`,
    );
  }
  if (opts.agent) parts.push("You can use the available tools when they help; after using them, answer with the result.");
  parts.push("Reply in the same language the user writes in.");
  if (opts.avatar?.trim()) parts.push(opts.avatar.trim());
  if (opts.extra.trim()) parts.push(opts.extra.trim());
  return parts.join("\n\n");
}

/**
 * History as seen by `speakerId`: its own messages stay assistant messages (with its tool
 * calls); the user's and the other characters' lines become user messages "Name: text".
 */
export function groupHistoryFor(speakerId: string, messages: ChatMessage[], userName: string, firstMemberId = ""): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const m of messages) {
    // Untagged replies (e.g. from before the chat became a group) belong to the first member.
    const from = m.speakerId ?? firstMemberId;
    if (m.role === "user") out.push({ ...m, content: `${userName}: ${m.content}` });
    else if (from === speakerId) out.push(m);
    else if (m.role === "assistant" && m.content.trim()) {
      out.push({ id: m.id, role: "user", content: `${m.speakerName ?? "?"}: ${stripAvatarTags(m.content)}`, at: m.at });
    }
    // other characters' tool calls / results are not shown
  }
  return out;
}

/** Removes a leading "Name:" the model sometimes adds. */
export function cleanGroupReply(name: string, text: string): string {
  const re = new RegExp(`^\\s*\\**${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\**\\s*:\\s*`, "i");
  return text.replace(re, "");
}
