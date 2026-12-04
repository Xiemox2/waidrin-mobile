// SPDX-License-Identifier: AGPL-3.0-or-later
// Export / import of a game as a ZIP with JSON files inside (see README):
// info, metadata, state, chat, characters, lorebook, memory, summary, vectors, config,
// branches + images/. Pure (fflate); file access is done by the caller.

import { schemas, type State } from "@waidrin/engine";
import { emptyVectorStore, type VectorStore } from "../rag/types";
import { parseVectorStore } from "../rag/vectors";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { SaveData, SaveMeta } from "./saves";
import type { GameExtrasData, GameImage } from "./types";

export const ARCHIVE_FORMAT = "waidrin-mobile-game";
export const ARCHIVE_VERSION = 1;

export interface ArchiveImage {
  file: string;
  bytes: Uint8Array;
}

export interface ImportOptions {
  branches: boolean;
  images: boolean;
  vectors: boolean;
}

export const DEFAULT_IMPORT_OPTIONS: ImportOptions = { branches: true, images: true, vectors: true };

export interface ImportedGame {
  name: string;
  originalId: string;
  data: SaveData;
  images: ArchiveImage[];
  /** v0.5: the game's vector memory (null if absent, off in the options or from v0.4). */
  vectorStore: VectorStore | null;
  info: Record<string, unknown>;
  /** v0.6.1: Chat / Agent long-term memory carried with the game (merged on import). */
  chatMemory?: unknown;
}

const json = (v: unknown) => strToU8(JSON.stringify(v, null, 1));

export function exportGameZip(opts: {
  meta: Pick<SaveMeta, "id" | "name" | "createdAt" | "updatedAt">;
  data: SaveData;
  images: ArchiveImage[];
  appVersion: string;
  /** v0.5: the game's vector memory (vectors.json). */
  vectorStore?: VectorStore | null;
  /** v0.6.1: Chat / Agent long-term memory (chat-memory.json). */
  chatMemory?: unknown;
}): Uint8Array {
  const { engine, extras } = opts.data;
  const { events, actions, characters, protagonist, apiKey: _key, ...state } = engine;
  const { memory, lorebook, cards, protagonistCardId, timeline, images, style, director, toolsEnabled: _tools, ...counters } = extras;
  const scenes = events
    .filter((e) => e.type === "location_change" && e.summary)
    .map((e) => ({ location: engine.locations[(e as { locationIndex: number }).locationIndex]?.name ?? "", summary: (e as { summary?: string }).summary }));
  const files: Record<string, Uint8Array> = {
    "info.json": json({ format: ARCHIVE_FORMAT, formatVersion: ARCHIVE_VERSION, app: "Waidrin Mobile", appVersion: opts.appVersion, exportedAt: new Date().toISOString() }),
    "metadata.json": json({
      id: opts.meta.id,
      name: opts.meta.name,
      createdAt: opts.meta.createdAt,
      updatedAt: opts.meta.updatedAt,
      view: engine.view,
      world: engine.world?.name ?? "",
      protagonist: protagonist?.name ?? "",
      turn: extras.turn,
      language: engine.language,
    }),
    "state.json": json({ ...state, apiKey: "" }),
    "chat.json": json({ events, actions }),
    "characters.json": json({ protagonist, characters, cards, protagonistCardId }),
    "lorebook.json": json(lorebook),
    "memory.json": json({ memory, ...counters }),
    "summary.json": json({ scenes, recent: memory.recent, immediate: memory.immediate }),
    // Vector memory (RAG) arrives in Phase 4; the file is already part of the format.
    "vectors.json": json(opts.vectorStore ?? emptyVectorStore()),
    "config.json": json({ style: style ?? null }),
    "branches.json": json(timeline ?? null),
    // v0.6: Director Mode plan (private notes; travel with the game and LAN sync).
    "director.json": json(director ?? null),
    ...(opts.chatMemory ? { "chat-memory.json": json(opts.chatMemory) } : {}),
    "images/index.json": json(images ?? []),
  };
  for (const img of opts.images) files[`images/${img.file}`] = img.bytes;
  return zipSync(files, { level: 6 });
}

function readJson<T>(files: Record<string, Uint8Array>, name: string, required: boolean): T | undefined {
  const f = files[name];
  if (!f) {
    if (required) throw new Error(`The archive has no ${name}`);
    return undefined;
  }
  try {
    return JSON.parse(strFromU8(f)) as T;
  } catch {
    throw new Error(`${name} is not valid JSON`);
  }
}

/**
 * Reads a game ZIP. Chat (model messages + the user's edits), lorebook, memory and
 * characters are always imported; branches, images and vectors can be left out.
 */
export function importGameZip(bytes: Uint8Array, options: ImportOptions = DEFAULT_IMPORT_OPTIONS): ImportedGame {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error("Not a ZIP file");
  }
  const info = readJson<Record<string, unknown>>(files, "info.json", true) ?? {};
  if (info.format !== ARCHIVE_FORMAT) throw new Error("This ZIP is not a Waidrin Mobile game");
  if (typeof info.formatVersion === "number" && info.formatVersion > ARCHIVE_VERSION) {
    throw new Error("The game was exported by a newer version of the app");
  }
  const meta = readJson<Record<string, unknown>>(files, "metadata.json", true) ?? {};
  const state = readJson<Record<string, unknown>>(files, "state.json", true) ?? {};
  const chat = readJson<{ events: unknown[]; actions: unknown[] }>(files, "chat.json", true);
  const chars = readJson<Record<string, unknown>>(files, "characters.json", true) ?? {};
  const lorebook = readJson<GameExtrasData["lorebook"]>(files, "lorebook.json", true) ?? [];
  const memory = readJson<Record<string, unknown>>(files, "memory.json", true) ?? {};
  const config = readJson<{ style?: GameExtrasData["style"] | null }>(files, "config.json", false) ?? {};

  const engine = {
    ...state,
    apiKey: "",
    events: chat?.events ?? [],
    actions: chat?.actions ?? [],
    characters: chars.characters ?? [],
    protagonist: chars.protagonist,
  } as unknown as State;
  const parsed = schemas.State.safeParse(engine);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`The game state is damaged (${issue.path.join(".")}: ${issue.message})`);
  }
  const { memory: layers, ...counters } = memory as { memory: GameExtrasData["memory"] } & Record<string, unknown>;
  const extras: GameExtrasData = {
    version: 1,
    memory: layers,
    lorebook,
    cards: (chars.cards as GameExtrasData["cards"]) ?? [],
    protagonistCardId: (chars.protagonistCardId as string | null) ?? null,
    turn: Number(counters.turn ?? 0),
    lastConsolidationTurn: Number(counters.lastConsolidationTurn ?? 0),
    consolidatedEventIndex: Number(counters.consolidatedEventIndex ?? 0),
    scenesProcessed: Number(counters.scenesProcessed ?? 0),
    consolidations: (counters.consolidations as GameExtrasData["consolidations"]) ?? [],
  };
  if (!extras.memory || !Array.isArray(extras.memory.macro)) throw new Error("memory.json is damaged");
  if (config.style) extras.style = config.style;
  const director = readJson<GameExtrasData["director"] | null>(files, "director.json", false);
  if (director && typeof director.plan === "string") extras.director = director;
  if (options.branches) {
    const timeline = readJson<GameExtrasData["timeline"] | null>(files, "branches.json", false);
    if (timeline) extras.timeline = timeline;
  }
  const images: ArchiveImage[] = [];
  if (options.images) {
    const index = readJson<GameImage[]>(files, "images/index.json", false) ?? [];
    const kept: GameImage[] = [];
    for (const img of index) {
      const file = files[`images/${img.file}`];
      if (file && /^[\w.-]+$/.test(img.file)) {
        kept.push(img);
        images.push({ file: img.file, bytes: file });
      }
    }
    extras.images = kept;
  }
  // v0.4 wrote {format: "none"} here; v0.5 writes the vector store (parseVectorStore → null for the old one).
  const vectorStore = options.vectors ? parseVectorStore(readJson<unknown>(files, "vectors.json", false)) : null;
  return {
    name: String(meta.name ?? "Imported game"),
    originalId: String(meta.id ?? ""),
    data: { version: 1, engine: parsed.data as State, extras },
    images,
    vectorStore: vectorStore && vectorStore.chunks.length > 0 ? vectorStore : null,
    info,
    chatMemory: readJson<unknown>(files, "chat-memory.json", false) ?? null,
  };
}

export type ConflictChoice = "replace" | "rename" | "exportThenReplace";

/** An existing save the import collides with: same id, or else same name. */
export function findConflict(list: SaveMeta[], imported: Pick<ImportedGame, "name" | "originalId">): SaveMeta | undefined {
  return list.find((m) => m.id === imported.originalId) ?? list.find((m) => m.name.trim().toLowerCase() === imported.name.trim().toLowerCase());
}

/** "Name (2)", "Name (3)"... not used by any save. */
export function uniqueName(list: SaveMeta[], name: string): string {
  const taken = new Set(list.map((m) => m.name.trim().toLowerCase()));
  if (!taken.has(name.trim().toLowerCase())) return name;
  for (let i = 2; ; i++) {
    const candidate = `${name} (${i})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** File name for the export ("My game" → "waidrin-My_game-2026-12-04.zip"). */
export function archiveFileName(name: string, date = new Date()): string {
  const safe = name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_").slice(0, 40) || "game";
  return `waidrin-${safe}-${date.toISOString().slice(0, 10)}.zip`;
}
