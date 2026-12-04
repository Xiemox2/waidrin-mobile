// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 embeddings: on-device (llama.rn with a GGUF embeddings model, its own context
// with `embedding: true`) or an OpenAI-compatible POST /v1/embeddings (API / LAN).
// The on-device context goes through the device gate (gate.ts), so it waits while an
// image app has the RAM, and is freed after use when "unloadAfterUse" is on.

import { smokeTestDone } from "../engine/session";
import { fetch as expoFetch } from "expo/fetch";
import { enterDevice } from "../backends/device/gate";
import { getSecret } from "../settings/secrets";
import type { RagSettings } from "./types";

// biome-ignore lint/suspicious/noExplicitAny: llama.rn context
let ctx: any = null;
let ctxKey = "";

export const modelName = (s: RagSettings) => (s.backend === "device" ? (s.modelPath.split("/").pop() ?? "") : `http:${s.httpModel}`);

async function deviceContext(s: RagSettings) {
  const key = [s.modelPath, s.contextLength, s.gpuLayers].join("|");
  if (ctx && ctxKey === key) return ctx;
  await unloadEmbeddings();
  if (!s.modelPath) throw new Error("No embeddings model selected (☰ → Vector memory / tools)");
  const llama = require("llama.rn");
  await smokeTestDone(); // v0.7.0 engine check first
  ctx = await llama.initLlama({ model: s.modelPath, embedding: true, n_ctx: s.contextLength, n_batch: s.contextLength, n_ubatch: s.contextLength, n_gpu_layers: s.gpuLayers, use_mlock: false });
  ctxKey = key;
  return ctx;
}

export async function unloadEmbeddings(): Promise<void> {
  const c = ctx;
  ctx = null;
  ctxKey = "";
  if (c) await c.release().catch(() => undefined);
}

export function embeddingsLoaded(): boolean {
  return ctx !== null;
}

async function httpEmbed(s: RagSettings, texts: string[]): Promise<number[][]> {
  const key = s.httpKey === "none" ? "" : getSecret(s.httpKey);
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 16) {
    const batch = texts.slice(i, i + 16);
    const r = await expoFetch(`${s.httpUrl.trim().replace(/\/+$/, "")}/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model: s.httpModel, input: batch }),
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`Embeddings HTTP ${r.status}: ${text.slice(0, 200)}`);
    const data = (JSON.parse(text) as { data?: { index?: number; embedding: number[] }[] }).data ?? [];
    const sorted = [...data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    if (sorted.length !== batch.length) throw new Error("The embeddings server returned a different number of vectors");
    out.push(...sorted.map((d) => d.embedding));
  }
  return out;
}

/** Embeds `texts` (already prefixed). `keepLoaded` overrides unloadAfterUse for a batch of calls. */
export async function embedTexts(s: RagSettings, texts: string[], keepLoaded = false): Promise<number[][]> {
  if (texts.length === 0) return [];
  if (s.backend === "http") return httpEmbed(s, texts);
  const leave = await enterDevice();
  try {
    const c = await deviceContext(s);
    const out: number[][] = [];
    for (const t of texts) {
      const r = await c.embedding(t.slice(0, s.contextLength * 3));
      out.push(Array.from(r.embedding as number[]));
    }
    return out;
  } finally {
    leave();
    if (s.unloadAfterUse && !keepLoaded) await unloadEmbeddings();
  }
}
