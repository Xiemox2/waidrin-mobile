// SPDX-License-Identifier: AGPL-3.0-or-later
// Save slots ("My games"). Each slot stores Waidrin's state + the Phase 2 extras
// (memory, lorebook, cards). The storage is injected: files on the phone
// (see saveStorage.ts), memory in tests.

import { schemas, type State } from "@waidrin/engine";
import { makeId } from "./text";
import type { GameExtrasData } from "./types";

export interface SaveStorage {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface SaveMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  view: State["view"];
  worldName: string;
  protagonistName: string;
  locationName: string;
  turn: number;
}

export interface SaveData {
  version: 1;
  engine: State;
  extras: GameExtrasData;
}

const INDEX_KEY = "index";
const CURRENT_KEY = "current";
const slotKey = (id: string) => `slot_${id}`;

/** Only the serialisable Waidrin state (no backends, plugins or functions; never the API key). */
export function snapshotEngine(state: State): State {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(schemas.State.shape)) {
    out[key] = (state as unknown as Record<string, unknown>)[key];
  }
  out.apiKey = "";
  return JSON.parse(JSON.stringify(out)) as State;
}

export function describe(engine: State, extras: GameExtrasData): Omit<SaveMeta, "id" | "name" | "createdAt" | "updatedAt"> {
  const started = engine.view === "scenario" || engine.view === "chat";
  return {
    view: engine.view,
    worldName: started ? engine.world.name : "",
    protagonistName: started ? engine.protagonist.name : "",
    locationName: engine.view === "chat" ? (engine.locations[engine.protagonist.locationIndex]?.name ?? "") : "",
    turn: extras.turn,
  };
}

export class SaveManager {
  constructor(private readonly storage: SaveStorage) {}

  async list(): Promise<SaveMeta[]> {
    const raw = await this.storage.read(INDEX_KEY);
    if (!raw) return [];
    try {
      const list = JSON.parse(raw) as SaveMeta[];
      return Array.isArray(list) ? list.sort((a, b) => b.updatedAt - a.updatedAt) : [];
    } catch {
      return [];
    }
  }

  private async writeIndex(list: SaveMeta[]): Promise<void> {
    await this.storage.write(INDEX_KEY, JSON.stringify(list));
  }

  async getCurrentId(): Promise<string | null> {
    return this.storage.read(CURRENT_KEY);
  }

  async setCurrentId(id: string): Promise<void> {
    await this.storage.write(CURRENT_KEY, id);
  }

  /** Creates a slot holding `data` and returns its metadata. */
  async create(name: string, data: SaveData): Promise<SaveMeta> {
    const now = Date.now();
    const meta: SaveMeta = { id: makeId("g"), name: name.trim() || "?", createdAt: now, updatedAt: now, ...describe(data.engine, data.extras) };
    await this.storage.write(slotKey(meta.id), JSON.stringify(data));
    await this.writeIndex([...(await this.list()), meta]);
    return meta;
  }

  /** Overwrites a slot's data (autosave). Creates the index entry if it went missing. */
  async save(id: string, data: SaveData, fallbackName = "?"): Promise<void> {
    await this.storage.write(slotKey(id), JSON.stringify(data));
    const list = await this.list();
    const index = list.findIndex((m) => m.id === id);
    const now = Date.now();
    if (index >= 0) list[index] = { ...list[index], updatedAt: now, ...describe(data.engine, data.extras) };
    else list.push({ id, name: fallbackName, createdAt: now, updatedAt: now, ...describe(data.engine, data.extras) });
    await this.writeIndex(list);
  }

  async load(id: string): Promise<SaveData> {
    const raw = await this.storage.read(slotKey(id));
    if (!raw) throw new Error("Save not found");
    const data = JSON.parse(raw) as SaveData;
    const parsed = schemas.State.safeParse({ ...data.engine, apiKey: "" });
    if (!parsed.success) throw new Error("The saved game is damaged or from an incompatible version");
    return data;
  }

  async rename(id: string, name: string): Promise<void> {
    const clean = name.trim();
    if (!clean) return;
    const list = await this.list();
    await this.writeIndex(list.map((m) => (m.id === id ? { ...m, name: clean } : m)));
  }

  async remove(id: string): Promise<void> {
    await this.storage.remove(slotKey(id));
    await this.writeIndex((await this.list()).filter((m) => m.id !== id));
    if ((await this.getCurrentId()) === id) await this.storage.remove(CURRENT_KEY);
  }
}

export function memorySaveStorage(): SaveStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    read: async (k) => map.get(k) ?? null,
    write: async (k, v) => {
      map.set(k, v);
    },
    remove: async (k) => {
      map.delete(k);
    },
  };
}
