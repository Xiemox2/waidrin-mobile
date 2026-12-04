// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 vector memory for the current game: vectors/<saveId>.json (exported in the ZIP as
// vectors.json), incremental indexing after each turn, retrieval before each turn.
// Indexing and retrieval never block or break a turn: errors go to lastRagError.

import { getState } from "@waidrin/engine";
import * as FileSystem from "expo-file-system/legacy";
import { create } from "zustand";
import { getExtras, useRuntime } from "../game/store";
import { getSettings } from "../settings/store";
import { embedTexts, modelName, unloadEmbeddings } from "./embedder";
import { emptyVectorStore, type VectorStore } from "./types";
import { applyIndex, gameDrafts, parseVectorStore, planIndex, prefixesFor, queryFor, search } from "./vectors";

export const vectorsDir = () => `${FileSystem.documentDirectory}vectors/`;
export const vectorsFile = (saveId: string) => `${vectorsDir()}${saveId}.json`;

export const useRag = create<{ indexing: boolean; chunks: number; lastError: string; lastQuery: string; lastText: string; lastTokens: number }>(() => ({
  indexing: false,
  chunks: 0,
  lastError: "",
  lastQuery: "",
  lastText: "",
  lastTokens: 0,
}));

let cache: { saveId: string; store: VectorStore } | null = null;
let pending: Promise<void> = Promise.resolve();

export async function loadVectorStore(saveId: string): Promise<VectorStore> {
  if (cache?.saveId === saveId) return cache.store;
  let store = emptyVectorStore();
  try {
    const info = await FileSystem.getInfoAsync(vectorsFile(saveId));
    if (info.exists) store = parseVectorStore(JSON.parse(await FileSystem.readAsStringAsync(vectorsFile(saveId)))) ?? store;
  } catch {
    // damaged file: rebuilt by the next indexing
  }
  cache = { saveId, store };
  useRag.setState({ chunks: store.chunks.length });
  return store;
}

export async function saveVectorStore(saveId: string, store: VectorStore): Promise<void> {
  const info = await FileSystem.getInfoAsync(vectorsDir());
  if (!info.exists) await FileSystem.makeDirectoryAsync(vectorsDir(), { intermediates: true });
  await FileSystem.writeAsStringAsync(vectorsFile(saveId), JSON.stringify(store));
  cache = { saveId, store };
  useRag.setState({ chunks: store.chunks.length });
}

export async function deleteVectorStore(saveId: string): Promise<void> {
  if (cache?.saveId === saveId) cache = null;
  await FileSystem.deleteAsync(vectorsFile(saveId), { idempotent: true });
}

/** Brings the current game's vectors up to date (queued; one indexing at a time). */
export function indexCurrentGame(): Promise<void> {
  const s = getSettings().rag;
  const saveId = useRuntime.getState().currentSaveId;
  if (!s.enabled || !saveId) return pending;
  pending = pending.then(async () => {
    useRag.setState({ indexing: true });
    try {
      const state = getState();
      const model = modelName(s);
      const store = await loadVectorStore(saveId);
      const drafts = gameDrafts(state.events, { protagonist: state.protagonist.name, locations: state.locations.map((l) => l.name) }, getExtras(), s);
      const plan = planIndex(store, drafts, model);
      if (plan.embed.length === 0 && plan.dropped.length === 0) return;
      const { doc } = prefixesFor(s, model);
      const vectors = await embedTexts(s, plan.embed.map((d) => `${doc}${d.text}`));
      if (useRuntime.getState().currentSaveId !== saveId) return; // game switched meanwhile
      await saveVectorStore(saveId, applyIndex(store, plan, vectors, model));
      useRag.setState({ lastError: "" });
    } catch (e) {
      useRag.setState({ lastError: e instanceof Error ? e.message : String(e) });
    } finally {
      useRag.setState({ indexing: false });
    }
  });
  return pending;
}

/** Searches the current game's vector memory. */
export async function searchMemory(query: string, opts: { skipRecent?: boolean; budget?: number } = {}): Promise<{ text: string; tokens: number; hits: number }> {
  const s = getSettings().rag;
  const saveId = useRuntime.getState().currentSaveId;
  if (!s.enabled || !saveId) return { text: "", tokens: 0, hits: 0 };
  await pending;
  const store = await loadVectorStore(saveId);
  if (store.chunks.length === 0) return { text: "", tokens: 0, hits: 0 };
  const model = modelName(s);
  if (store.model !== model) return { text: "", tokens: 0, hits: 0 };
  const { query: qp } = prefixesFor(s, model);
  const [vector] = await embedTexts(s, [`${qp}${query}`]);
  const events = getState().events.length;
  const res = search(store, vector, {
    topK: s.topK,
    minScore: s.minScore,
    budget: opts.budget ?? s.budget,
    skipFromEvent: opts.skipRecent === false ? undefined : Math.max(0, events - s.skipRecentEvents),
  });
  return { text: res.text, tokens: res.tokens, hits: res.hits.length };
}

/** Before a turn: retrieve chunks related to the action (put into the prompt by the engine hook). */
export async function retrieveForTurn(action: string): Promise<string> {
  const s = getSettings().rag;
  if (!s.enabled) return "";
  try {
    const query = queryFor(getState().events, action);
    const res = await searchMemory(query);
    useRag.setState({ lastQuery: query, lastText: res.text, lastTokens: res.tokens, lastError: "" });
    return res.text;
  } catch (e) {
    useRag.setState({ lastError: e instanceof Error ? e.message : String(e) });
    return "";
  }
}

/** Rebuilds the whole index (e.g. after changing the embeddings model). */
export async function reindexCurrentGame(): Promise<void> {
  const saveId = useRuntime.getState().currentSaveId;
  if (!saveId) return;
  await pending;
  await saveVectorStore(saveId, emptyVectorStore());
  await indexCurrentGame();
}

export { unloadEmbeddings };
