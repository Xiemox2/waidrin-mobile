// SPDX-License-Identifier: AGPL-3.0-or-later
// "Pure client" backends: an OpenAI-compatible cloud API or a LAN server.

import { type FetchLike, OpenAICompatibleBackend, type OpenAICompatibleSettings } from "@waidrin/engine";
import { fetch as expoFetch } from "expo/fetch";
import { getSecret, type SecretId } from "../settings/secrets";
import { httpSamplerParams } from "../settings/samplers";
import { getSettings, type HttpBackendConfig, NEUTRAL_SAMPLERS } from "../settings/store";

// expo/fetch supports streaming response bodies (needed for token-by-token narration).
const streamingFetch = expoFetch as unknown as FetchLike;

function toEngineSettings(config: HttpBackendConfig, apiKey: string): OpenAICompatibleSettings {
  const narrationParams: Record<string, unknown> = { temperature: config.temperature };
  const generationParams: Record<string, unknown> = { temperature: Math.max(0, config.temperature - 0.1) };
  if (config.samplerExtras) {
    // Same samplers upstream Waidrin uses with llama.cpp server.
    narrationParams.min_p = 0.03;
    narrationParams.dry_multiplier = 0.8;
  }
  // v0.4 detailed samplers (only non-neutral values are sent).
  Object.assign(narrationParams, httpSamplerParams(config.samplers ?? NEUTRAL_SAMPLERS));
  if ((config.samplers?.seed ?? -1) >= 0) generationParams.seed = config.samplers.seed;
  return {
    baseUrl: config.baseUrl.trim(),
    apiKey,
    model: config.model.trim(),
    structuredMode: config.structuredMode,
    tokenLimitParam: config.tokenLimitParam,
    maxTokens: config.maxTokens,
    narrationParams,
    generationParams,
  };
}

export function createHttpBackend(kind: SecretId): OpenAICompatibleBackend {
  return new OpenAICompatibleBackend(() => {
    const s = getSettings();
    return toEngineSettings(kind === "api" ? s.api : s.lan, getSecret(kind));
  }, streamingFetch);
}

/** Current engine-style settings of the API or LAN backend (used by Chat / Agent mode). */
export function getHttpSettings(kind: SecretId): OpenAICompatibleSettings {
  const s = getSettings();
  return toEngineSettings(kind === "api" ? s.api : s.lan, getSecret(kind));
}

export { streamingFetch };

/** Builds a throwaway backend for testing a config that may not be saved yet. */
export function createHttpBackendFor(config: HttpBackendConfig, apiKey: string): OpenAICompatibleBackend {
  return new OpenAICompatibleBackend(() => toEngineSettings(config, apiKey), streamingFetch);
}
