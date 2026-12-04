// SPDX-License-Identifier: AGPL-3.0-or-later
// App settings (backend configuration, languages). Secrets live in ./secrets.ts.

import AsyncStorage from "@react-native-async-storage/async-storage";
import type { StructuredOutputMode, TokenLimitParam } from "@waidrin/engine";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { DEFAULT_MEMORY_SETTINGS, type MemorySettings } from "../game/types";
import type { LanguagePreference } from "../i18n";

export type BackendKind = "api" | "lan" | "device";
export type LanPreset = "llamacpp" | "koboldcpp" | "openai";

export interface HttpBackendConfig {
  baseUrl: string;
  model: string;
  structuredMode: StructuredOutputMode;
  tokenLimitParam: TokenLimitParam;
  maxTokens: number;
  contextLength: number;
  temperature: number;
  /** Send llama.cpp-specific samplers (min_p, dry_multiplier) like upstream Waidrin. */
  samplerExtras: boolean;
}

export interface LanBackendConfig extends HttpBackendConfig {
  preset: LanPreset;
}

export interface DeviceBackendConfig {
  /** Runtime ID from the on-device runtime registry (e.g. "llama.rn"). */
  runtime: string;
  /** Absolute file:// path of the selected GGUF model. */
  modelPath: string;
  contextLength: number;
  maxTokens: number;
  gpuLayers: number;
  useHtp: boolean;
  threads: number;
  temperature: number;
  /** Text LoRA adapters (GGUF) applied on top of the model, via llama.rn. */
  loras: LoraConfig[];
  /** MoE: number of layers whose expert weights stay on the CPU when offloading (llama.rn `n_cpu_moe`). */
  nCpuMoe: number;
  /** Memory-map the model file (lets big/MoE models load without copying them into RAM). */
  useMmap: boolean;
}

export interface LoraConfig {
  /** Absolute file:// path of the GGUF LoRA adapter. */
  uri: string;
  name: string;
  scale: number;
  enabled: boolean;
}

export interface SettingsState {
  uiLanguage: LanguagePreference;
  storyLanguage: LanguagePreference;
  activeBackend: BackendKind;
  api: HttpBackendConfig;
  lan: LanBackendConfig;
  device: DeviceBackendConfig;
  /** Phase 2: memory layers, lorebook and consolidation. */
  memory: MemorySettings;
  update: (fn: (s: SettingsState) => Partial<SettingsState>) => void;
}

export const LAN_PRESET_DEFAULTS: Record<LanPreset, Partial<LanBackendConfig>> = {
  llamacpp: { baseUrl: "http://192.168.1.100:8080/v1", structuredMode: "json_schema", samplerExtras: true, tokenLimitParam: "both" },
  koboldcpp: { baseUrl: "http://192.168.1.100:5001/v1", structuredMode: "json_schema", samplerExtras: false, tokenLimitParam: "max_tokens" },
  openai: { baseUrl: "http://192.168.1.100:1234/v1", structuredMode: "json_schema", samplerExtras: false, tokenLimitParam: "max_tokens" },
};

export const defaultSettings: Omit<SettingsState, "update"> = {
  uiLanguage: "auto",
  storyLanguage: "auto",
  activeBackend: "api",
  api: {
    baseUrl: "https://openrouter.ai/api/v1",
    model: "",
    structuredMode: "json_schema",
    tokenLimitParam: "max_tokens",
    maxTokens: 4096,
    contextLength: 32768,
    temperature: 0.6,
    samplerExtras: false,
  },
  lan: {
    preset: "llamacpp",
    baseUrl: "http://192.168.1.100:8080/v1",
    model: "",
    structuredMode: "json_schema",
    tokenLimitParam: "both",
    maxTokens: 4096,
    contextLength: 16384,
    temperature: 0.6,
    samplerExtras: true,
  },
  device: {
    runtime: "llama.rn",
    modelPath: "",
    contextLength: 8192,
    maxTokens: 2048,
    gpuLayers: 0,
    useHtp: false,
    threads: 0,
    temperature: 0.6,
    loras: [],
    nCpuMoe: 0,
    useMmap: true,
  },
  memory: DEFAULT_MEMORY_SETTINGS,
};

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      ...defaultSettings,
      update: (fn) => set((s) => fn(s)),
    }),
    {
      name: "waidrin-mobile-settings",
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ update: _update, ...rest }) => rest,
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsState>;
        return {
          ...current,
          ...p,
          api: { ...current.api, ...(p.api ?? {}) },
          lan: { ...current.lan, ...(p.lan ?? {}) },
          device: { ...current.device, ...(p.device ?? {}) },
          memory: { ...current.memory, ...(p.memory ?? {}) },
        };
      },
    },
  ),
);

export function getSettings(): SettingsState {
  return useSettings.getState();
}
