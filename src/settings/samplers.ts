// SPDX-License-Identifier: AGPL-3.0-or-later
// Detailed sampler settings → request params, and which settings the current backend /
// model actually uses (the red dot in Settings). Pure.

import type { DeviceModelInfo } from "../backends/device/types";
import type { MemorySettings } from "../game/types";
import { imageAppFor, imageRunsOnPhone } from "../images/apps";
import type { ImageSettings } from "../images/types";
import type { VoiceSettings } from "../voice/types";
import type { BackendKind, DeviceBackendConfig, HttpBackendConfig, LanBackendConfig, SamplerSettings } from "./store";

/** OpenAI-style names (llama.cpp server / KoboldCpp also read top_k, min_p, repeat_penalty). */
export function httpSamplerParams(s: SamplerSettings): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  if (s.topP < 1) p.top_p = s.topP;
  if (s.topK > 0) p.top_k = s.topK;
  if (s.minP > 0) p.min_p = s.minP;
  if (s.repeatPenalty !== 1) p.repeat_penalty = s.repeatPenalty;
  if (s.presencePenalty !== 0) p.presence_penalty = s.presencePenalty;
  if (s.frequencyPenalty !== 0) p.frequency_penalty = s.frequencyPenalty;
  if (s.seed >= 0) p.seed = s.seed;
  return p;
}

/** llama.rn completion param names. */
export function llamaRnSamplerParams(s: SamplerSettings): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  if (s.topP < 1) p.top_p = s.topP;
  if (s.topK > 0) p.top_k = s.topK;
  p.min_p = s.minP;
  if (s.repeatPenalty !== 1) p.penalty_repeat = s.repeatPenalty;
  if (s.presencePenalty !== 0) p.penalty_present = s.presencePenalty;
  if (s.frequencyPenalty !== 0) p.penalty_freq = s.frequencyPenalty;
  if (s.seed >= 0) p.seed = s.seed;
  return p;
}

/** Map of setting key → i18n key ("unused.*") of the reason it is not used now (absent = used). */
export type Unused = Partial<Record<string, string>>;

const NON_OPENAI = "unused.nonOpenai";

export function backendUnused(kind: BackendKind, config: HttpBackendConfig | LanBackendConfig | DeviceBackendConfig, info?: DeviceModelInfo | null): Unused {
  const u: Unused = {};
  if (kind === "device") {
    const d = config as DeviceBackendConfig;
    if (d.gpuLayers === 0 && !d.useHtp) u.nCpuMoe = "unused.moeNoOffload";
    else if (info && info.expertCount <= 0) u.nCpuMoe = "unused.notMoe";
    if (!d.loras.some((l) => l.enabled)) u.loras = "unused.noLora";
    return u;
  }
  const h = config as HttpBackendConfig;
  const isOpenAI = /api\.openai\.com/i.test(h.baseUrl);
  if (kind === "api") {
    if (isOpenAI) {
      u.topK = "unused.openaiIgnores";
      u.minP = "unused.openaiIgnores";
      u.repeatPenalty = "unused.openaiRepeat";
      u.samplerExtras = "unused.openaiIgnores";
    } else {
      u.topK = NON_OPENAI;
      u.minP = NON_OPENAI;
      u.repeatPenalty = NON_OPENAI;
    }
  }
  if (kind === "lan" && (config as LanBackendConfig).preset === "openai") {
    u.samplerExtras = "unused.llamacppOnly";
  }
  return u;
}

export function imageUnused(s: ImageSettings, textOnDevice = false): Unused {
  const u: Unused = {};
  if (s.backend !== "a1111") {
    if (s.backend !== "nightmare") u.model = "unused.imgModel";
    u.loras = s.backend === "nightmare" ? "unused.nmLoras" : "unused.imgLoras";
    u.scale = "unused.imgScale";
    u.upscaler = u.scale;
  }
  if (s.backend === "openai") {
    u.steps = "unused.imgApi";
    u.cfg = "unused.imgApi";
    u.sampler = "unused.imgApi";
    u.seed = "unused.imgApi";
    u.negativePrompt = "unused.imgApi";
  }
  if (s.backend === "localdream") u.sampler = "unused.ldScheduler";
  if (s.backend === "device") {
    for (const k of ["model", "loras", "scale", "upscaler", "steps", "cfg", "sampler", "seed", "negativePrompt"]) u[k] = "unused.imgDevice";
  }
  // v0.4.1: orchestration options (apps.ts / orchestrator.ts).
  if (!imageAppFor(s.backend)) {
    u.autoOpenApp = "unused.notPhoneApp";
    u.returnToApp = u.autoOpenApp;
    u.waitTimeoutSec = u.autoOpenApp;
  } else if (!s.autoOpenApp) u.returnToApp = "unused.autoOpenOff";
  if (!imageRunsOnPhone(s)) {
    u.releaseTextModel = "unused.imageNotOnPhone";
    u.reloadMode = u.releaseTextModel;
  } else if (!textOnDevice) {
    u.releaseTextModel = "unused.textNotOnDevice";
    u.reloadMode = u.releaseTextModel;
  } else if (!s.releaseTextModel) u.reloadMode = "unused.releaseOff";
  return u;
}

export function voiceUnused(v: VoiceSettings): Unused {
  const u: Unused = {};
  if (v.tts !== "http") {
    u.ttsUrl = "unused.ttsHttp";
    u.ttsModel = u.ttsUrl;
    u.ttsVoice = u.ttsUrl;
  }
  if (v.tts !== "system") {
    u.systemVoice = "unused.ttsSystem";
    u.pitch = "unused.ttsSystem";
  }
  if (v.tts === "off") {
    u.autoRead = "unused.ttsOff";
    u.rate = u.autoRead;
  }
  if (v.stt !== "http") {
    u.sttUrl = "unused.sttHttp";
    u.sttModel = u.sttUrl;
  }
  return u;
}

export function memoryUnused(m: MemorySettings): Unused {
  const u: Unused = {};
  if (!m.memoryEnabled) {
    u.macroBudget = "unused.memoryOff";
    u.recentBudget = u.macroBudget;
    u.immediateBudget = u.macroBudget;
  }
  if (!m.loreEnabled) u.loreBudget = "unused.loreOff";
  if (!m.autoConsolidate) u.consolidateEvery = "unused.consolidateOff";
  if (!m.memoryEnabled && !m.loreEnabled) {
    u.maxShare = "unused.memoryLoreOff";
    u.scanDepth = u.maxShare;
  } else if (!m.loreEnabled) u.scanDepth = "unused.scanLore";
  return u;
}
