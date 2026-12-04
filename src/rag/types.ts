// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 RAG / vector memory: settings and the per-game vector store (vectors.json).

export type EmbeddingBackend = "device" | "http";

export interface RagSettings {
  enabled: boolean;
  backend: EmbeddingBackend;
  /** On-device: a GGUF embeddings model (documentDirectory/embeddings/). */
  modelPath: string;
  contextLength: number;
  gpuLayers: number;
  /** Free the embeddings model after each indexing / search (saves RAM). */
  unloadAfterUse: boolean;
  /** OpenAI-compatible POST {url}/embeddings. */
  httpUrl: string;
  httpModel: string;
  /** Which saved key to send (none, the API one or the LAN one). */
  httpKey: "none" | "api" | "lan";
  /** Prefixes some models need (e5: "query: " / "passage: "). "auto" picks them from the model name. */
  prefixMode: "auto" | "none" | "custom";
  queryPrefix: string;
  docPrefix: string;
  /** Retrieval. */
  topK: number;
  minScore: number;
  budget: number;
  /** Events this close to the end are already in the story context: not retrieved. */
  skipRecentEvents: number;
  indexLore: boolean;
  indexMemory: boolean;
}

export const DEFAULT_RAG_SETTINGS: RagSettings = {
  enabled: false,
  backend: "device",
  modelPath: "",
  contextLength: 512,
  gpuLayers: 0,
  unloadAfterUse: true,
  httpUrl: "http://192.168.1.100:8080/v1",
  httpModel: "nomic-embed-text",
  httpKey: "none",
  prefixMode: "auto",
  queryPrefix: "",
  docPrefix: "",
  topK: 5,
  minScore: 0.3,
  budget: 600,
  skipRecentEvents: 8,
  indexLore: true,
  indexMemory: true,
};

/** Downloadable GGUF embedding models (checked 2026-12-04). */
export const SUGGESTED_EMBEDDING_MODELS = [
  {
    name: "multilingual-e5-small Q8_0 (132 MB, ES/EN…)",
    url: "https://huggingface.co/keisuke-miyako/multilingual-e5-small-gguf-q8_0/resolve/main/multilingual-e5-small-Q8_0.gguf",
  },
  {
    name: "nomic-embed-text v1.5 Q4_K_M (84 MB, English)",
    url: "https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF/resolve/main/nomic-embed-text-v1.5.Q4_K_M.gguf",
  },
  {
    name: "bge-m3 Q4_K_M (438 MB, multilingual, best quality)",
    url: "https://huggingface.co/lm-kit/bge-m3-gguf/resolve/main/bge-m3-Q4_K_M.gguf",
  },
];

export type ChunkSource = "story" | "lore" | "memory";

export interface VectorChunk {
  id: string;
  source: ChunkSource;
  /** story: first..last event index covered; lore: entry id; memory: category / layer. */
  ref: string;
  eventStart?: number;
  eventEnd?: number;
  text: string;
  /** Hash of the embedded text (re-embedded when it changes). */
  hash: string;
  /** Float32 vector, base64. */
  vector: string;
}

export interface VectorStore {
  format: "waidrin-mobile-vectors";
  version: 1;
  /** Model that made the vectors (switching model re-indexes everything). */
  model: string;
  dims: number;
  chunks: VectorChunk[];
  updatedAt: number;
}

export const emptyVectorStore = (model = ""): VectorStore => ({ format: "waidrin-mobile-vectors", version: 1, model, dims: 0, chunks: [], updatedAt: 0 });
