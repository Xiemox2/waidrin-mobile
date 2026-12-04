// SPDX-License-Identifier: AGPL-3.0-or-later
// Saved chats (like the game save slots): an index + one JSON file per chat.

import type { SaveStorage } from "../game/saves";
import { makeId } from "../game/text";
import type { ChatMeta, ChatSession } from "./types";

const INDEX = "index";
const slot = (id: string) => `chat_${id}`;

export function metaOf(s: ChatSession): ChatMeta {
  return {
    id: s.id,
    name: s.name,
    cardName: (s.members?.length ?? 0) > 1 ? (s.members ?? []).map((m) => m.name).join(", ") : (s.card?.name ?? ""),
    memberCount: s.members?.length ?? (s.card ? 1 : 0),
    agent: s.agent,
    messageCount: s.messages.length,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

export class ChatManager {
  constructor(private readonly storage: SaveStorage) {}

  async list(): Promise<ChatMeta[]> {
    const raw = await this.storage.read(INDEX);
    if (!raw) return [];
    try {
      const list = JSON.parse(raw) as ChatMeta[];
      return Array.isArray(list) ? list.sort((a, b) => b.updatedAt - a.updatedAt) : [];
    } catch {
      return [];
    }
  }

  private async putMeta(meta: ChatMeta) {
    const list = (await this.list()).filter((m) => m.id !== meta.id);
    await this.storage.write(INDEX, JSON.stringify([...list, meta]));
  }

  newSession(init: Omit<ChatSession, "version" | "id" | "createdAt" | "updatedAt" | "messages"> & { messages?: ChatSession["messages"] }): ChatSession {
    const now = Date.now();
    return { version: 1, id: makeId("c"), createdAt: now, updatedAt: now, messages: [], ...init };
  }

  async save(session: ChatSession): Promise<ChatSession> {
    const updated = { ...session, updatedAt: Date.now() };
    await this.storage.write(slot(updated.id), JSON.stringify(updated));
    await this.putMeta(metaOf(updated));
    return updated;
  }

  async load(id: string): Promise<ChatSession> {
    const raw = await this.storage.read(slot(id));
    if (!raw) throw new Error("Chat not found");
    const s = JSON.parse(raw) as ChatSession;
    if (!s || !Array.isArray(s.messages)) throw new Error("The saved chat is damaged");
    return s;
  }

  async rename(id: string, name: string): Promise<void> {
    const clean = name.trim();
    if (!clean) return;
    const s = await this.load(id);
    await this.save({ ...s, name: clean });
  }

  async remove(id: string): Promise<void> {
    await this.storage.remove(slot(id));
    const list = (await this.list()).filter((m) => m.id !== id);
    await this.storage.write(INDEX, JSON.stringify(list));
  }
}
