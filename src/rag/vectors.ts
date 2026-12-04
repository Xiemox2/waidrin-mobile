// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 vector memory (pure): chunking the story / lorebook / memory layers, incremental
// indexing (only new or changed text is embedded), cosine search within a token budget.

import type { Event } from "@waidrin/engine";
import { stripAvatarTags } from "../avatar/tags";
import { bytesToBase64, base64ToBytes } from "../game/cards";
import { approxTokens, truncateToTokens } from "../game/text";
import type { GameExtrasData } from "../game/types";
import type { RagSettings, VectorChunk, VectorStore } from "./types";

export function encodeVector(v: number[] | Float32Array): string {
  const f = v instanceof Float32Array ? v : Float32Array.from(v);
  return bytesToBase64(new Uint8Array(f.buffer, f.byteOffset, f.byteLength));
}

export function decodeVector(b64: string): Float32Array {
  const bytes = base64ToBytes(b64);
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return new Float32Array(copy.buffer, 0, Math.floor(copy.length / 4));
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na > 0 && nb > 0 ? dot / Math.sqrt(na * nb) : 0;
}

export function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(36)}${text.length.toString(36)}`;
}

export interface ChunkDraft {
  id: string;
  source: VectorChunk["source"];
  ref: string;
  eventStart?: number;
  eventEnd?: number;
  text: string;
}

const clean = (t: string) => stripAvatarTags(t).replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

/**
 * Story chunks: consecutive narration / actions, cut at location changes or at about
 * `maxTokens`. Chunk ids are their first event index, so earlier chunks stay stable.
 */
export function chunkStory(events: Event[], names: { protagonist: string; locations: string[] }, maxTokens = 160): ChunkDraft[] {
  const out: ChunkDraft[] = [];
  let buf: string[] = [];
  let start = -1;
  let where = "";
  const flush = (end: number) => {
    if (buf.length > 0) {
      const text = `${where ? `[${where}] ` : ""}${buf.join(" ")}`;
      out.push({ id: `s${start}`, source: "story", ref: `${start}-${end}`, eventStart: start, eventEnd: end, text });
    }
    buf = [];
    start = -1;
  };
  events.forEach((e, i) => {
    let piece = "";
    if (e.type === "location_change") {
      flush(i - 1);
      where = names.locations[e.locationIndex] ?? "";
      return;
    }
    if (e.type === "narration") piece = clean(e.text);
    else if (e.type === "action") piece = `${names.protagonist}: ${clean(e.action)}.`;
    if (!piece) return;
    if (start >= 0 && approxTokens(`${buf.join(" ")} ${piece}`) > maxTokens) flush(i - 1);
    if (start < 0) start = i;
    buf.push(piece);
  });
  flush(events.length - 1);
  return out;
}

export function chunkLore(extras: GameExtrasData): ChunkDraft[] {
  return extras.lorebook
    .filter((e) => e.enabled && e.content.trim())
    .map((e) => ({ id: `l:${e.id}`, source: "lore" as const, ref: e.id, text: truncateToTokens(`[${e.title}] ${clean(e.content)}`, 300) }));
}

export function chunkMemory(extras: GameExtrasData): ChunkDraft[] {
  return extras.memory.macro
    .filter((c) => c.content.trim())
    .map((c) => ({ id: `m:${c.name}`, source: "memory" as const, ref: c.name, text: truncateToTokens(`[${c.name}] ${clean(c.content)}`, 300) }));
}

export interface IndexPlan {
  /** Chunks kept as they are. */
  keep: VectorChunk[];
  /** Chunks to embed (new or changed). */
  embed: ChunkDraft[];
  /** Ids dropped (deleted lore, other branch, changed model…). */
  dropped: string[];
}

/** What needs embedding to bring `store` up to date with `drafts` (incremental). */
export function planIndex(store: VectorStore, drafts: ChunkDraft[], model: string): IndexPlan {
  const sameModel = store.model === model;
  const byId = new Map(store.chunks.map((c) => [c.id, c]));
  const keep: VectorChunk[] = [];
  const embed: ChunkDraft[] = [];
  const wanted = new Set<string>();
  for (const d of drafts) {
    wanted.add(d.id);
    const old = byId.get(d.id);
    if (sameModel && old && old.hash === hashText(d.text)) keep.push(old);
    else embed.push(d);
  }
  const dropped = store.chunks.filter((c) => !wanted.has(c.id) || !sameModel).map((c) => c.id);
  return { keep, embed, dropped };
}

/** Applies a plan: `vectors[i]` is the embedding of `plan.embed[i]`. */
export function applyIndex(store: VectorStore, plan: IndexPlan, vectors: number[][], model: string, now = Date.now()): VectorStore {
  if (vectors.length !== plan.embed.length) throw new Error("Embedding count mismatch");
  const fresh: VectorChunk[] = plan.embed.map((d, i) => ({ ...d, hash: hashText(d.text), vector: encodeVector(vectors[i]) }));
  const dims = vectors[0]?.length ?? store.dims;
  return { ...store, model, dims: plan.embed.length > 0 ? dims : store.model === model ? store.dims : 0, chunks: [...plan.keep, ...fresh], updatedAt: now };
}

export interface Hit {
  chunk: VectorChunk;
  score: number;
}

/** Best chunks for `query` (story chunks already in the context are skipped), within the budget. */
export function search(
  store: VectorStore,
  query: ArrayLike<number>,
  opts: { topK: number; minScore: number; budget: number; skipFromEvent?: number; sources?: VectorChunk["source"][] },
): { hits: Hit[]; text: string; tokens: number } {
  const scored: Hit[] = [];
  for (const chunk of store.chunks) {
    if (opts.sources && !opts.sources.includes(chunk.source)) continue;
    if (chunk.source === "story" && opts.skipFromEvent !== undefined && (chunk.eventEnd ?? 0) >= opts.skipFromEvent) continue;
    const score = cosine(query, decodeVector(chunk.vector));
    if (score >= opts.minScore) scored.push({ chunk, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const hits: Hit[] = [];
  let tokens = 0;
  for (const h of scored.slice(0, Math.max(1, opts.topK))) {
    const cost = approxTokens(h.chunk.text) + 1;
    if (tokens + cost > opts.budget) continue;
    hits.push(h);
    tokens += cost;
  }
  // Story chunks in chronological order read better.
  const ordered = [...hits].sort((a, b) => (a.chunk.eventStart ?? 1e9) - (b.chunk.eventStart ?? 1e9));
  return { hits, text: ordered.map((h) => `- ${h.chunk.text}`).join("\n\n"), tokens };
}

/** Prefixes for the model ("auto": e5 → query:/passage:, nomic → search_query:/search_document:). */
export function prefixesFor(settings: RagSettings, modelName: string): { query: string; doc: string } {
  if (settings.prefixMode === "none") return { query: "", doc: "" };
  if (settings.prefixMode === "custom") return { query: settings.queryPrefix, doc: settings.docPrefix };
  const m = modelName.toLowerCase();
  if (m.includes("e5")) return { query: "query: ", doc: "passage: " };
  if (m.includes("nomic")) return { query: "search_query: ", doc: "search_document: " };
  return { query: "", doc: "" };
}

/** Chunks to index for a game (story, and optionally lore and macro memory). */
export function gameDrafts(events: Event[], names: { protagonist: string; locations: string[] }, extras: GameExtrasData, settings: RagSettings): ChunkDraft[] {
  return [...chunkStory(events, names), ...(settings.indexLore ? chunkLore(extras) : []), ...(settings.indexMemory ? chunkMemory(extras) : [])];
}

/** Query text for a turn: the action plus the end of the last narration. */
export function queryFor(events: Event[], action: string): string {
  let last = "";
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === "narration") {
      last = clean(e.text);
      break;
    }
  }
  return [truncateToTokens(last, 120, "end"), action].filter(Boolean).join("\n");
}

export function parseVectorStore(raw: unknown): VectorStore | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Partial<VectorStore>;
  if (o.format !== "waidrin-mobile-vectors" || !Array.isArray(o.chunks)) return null;
  return {
    format: "waidrin-mobile-vectors",
    version: 1,
    model: String(o.model ?? ""),
    dims: Number(o.dims ?? 0),
    chunks: o.chunks.filter((c) => c && typeof c.id === "string" && typeof c.vector === "string" && typeof c.text === "string"),
    updatedAt: Number(o.updatedAt ?? 0),
  };
}
