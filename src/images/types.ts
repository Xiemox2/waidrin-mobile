// SPDX-License-Identifier: AGPL-3.0-or-later
// Pluggable image backends (Phase 3; Nightmare Mobile and the app orchestration in v0.4.1).

export type ImageBackendKind = "localdream" | "nightmare" | "a1111" | "openai" | "device";

/** When to load the text model again after it was freed for an image. */
export type ReloadMode = "lazy" | "immediate";

export interface ImageLora {
  name: string;
  weight: number;
  enabled: boolean;
}

export interface ImageSettings {
  enabled: boolean;
  backend: ImageBackendKind;
  /** Generate automatically for new places / characters. */
  autoScenes: boolean;
  autoCharacters: boolean;
  /** Local Dream backend server (same phone: http://127.0.0.1:8081). */
  localDreamUrl: string;
  /**
   * Local Dream "host mode" control API (same phone: http://127.0.0.1:8808). Only used when
   * localDreamModelId is set: Waidrin then asks Local Dream to load that model (POST /select).
   */
  localDreamControlUrl: string;
  localDreamModelId: string;
  /** Nightmare Mobile local API (Settings → Advanced → API; same phone: http://127.0.0.1:8820). Token in SecureStore. */
  nightmareUrl: string;
  /** Free the on-device text model (llama.rn) while an image app on this phone generates. */
  releaseTextModel: boolean;
  reloadMode: ReloadMode;
  /** Open Local Dream / Nightmare when its server does not answer. */
  autoOpenApp: boolean;
  /** Bring Waidrin Mobile back to the front after the image (Android may not allow it). */
  returnToApp: boolean;
  /** How long to wait for the image app's server, in seconds. */
  waitTimeoutSec: number;
  /** AUTOMATIC1111 / Forge / SD.Next WebUI with --api. */
  a1111Url: string;
  /** OpenAI-compatible images API (…/v1). Key: the "API" backend key when useApiKey. */
  openaiUrl: string;
  openaiModel: string;
  useApiKey: boolean;
  /** Checkpoint to use on A1111 (empty = the loaded one). */
  model: string;
  loras: ImageLora[];
  width: number;
  height: number;
  steps: number;
  cfg: number;
  /** A1111 sampler name / Local Dream scheduler ("dpm", "euler_a"...). */
  sampler: string;
  seed: number;
  /** Added before every prompt (style keywords). */
  stylePrompt: string;
  negativePrompt: string;
  /** Upscale factor (A1111 hires fix). 1 = off. */
  scale: number;
  upscaler: string;
}

export const DEFAULT_IMAGE_SETTINGS: ImageSettings = {
  enabled: false,
  backend: "localdream",
  autoScenes: true,
  autoCharacters: true,
  localDreamUrl: "http://127.0.0.1:8081",
  localDreamControlUrl: "http://127.0.0.1:8808",
  localDreamModelId: "",
  nightmareUrl: "http://127.0.0.1:8820",
  releaseTextModel: true,
  reloadMode: "lazy",
  autoOpenApp: true,
  returnToApp: true,
  waitTimeoutSec: 90,
  a1111Url: "http://192.168.1.100:7860",
  openaiUrl: "https://api.openai.com/v1",
  openaiModel: "gpt-image-1",
  useApiKey: true,
  model: "",
  loras: [],
  width: 512,
  height: 512,
  steps: 20,
  cfg: 7,
  sampler: "",
  seed: -1,
  stylePrompt: "fantasy illustration, detailed, dramatic lighting",
  negativePrompt: "lowres, blurry, bad anatomy, text, watermark",
  scale: 1,
  upscaler: "R-ESRGAN 4x+",
};

export interface GeneratedImage {
  base64: string;
  ext: "png" | "jpg";
  width: number;
  height: number;
  seed?: number;
}

export type ImageFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
  body?: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> } } | null;
}>;
