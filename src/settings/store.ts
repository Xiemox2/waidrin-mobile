// SPDX-License-Identifier: AGPL-3.0-or-later
// App settings (backend configuration, languages). Secrets live in ./secrets.ts.

import { DEFAULT_CHAT_MEMORY_SETTINGS } from "../chat/memory";
import { type AppearanceSettings, DEFAULT_APPEARANCE, migrateAppearance } from "../theme";
import { type BackupSettings, DEFAULT_BACKUP_SETTINGS } from "../game/backup";
import { DEFAULT_DIRECTOR_SETTINGS, type DirectorSettings } from "../game/director";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { StructuredOutputMode, TokenLimitParam } from "@waidrin/engine";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { DEFAULT_MEMORY_SETTINGS, type MemorySettings } from "../game/types";
import type { LanguagePreference } from "../i18n";
import { DEFAULT_IMAGE_SETTINGS, type ImageSettings } from "../images/types";
import { normalizeToolsDefault } from "../chat/toolsGate";
import { DEFAULT_RAG_SETTINGS, type RagSettings } from "../rag/types";

/** v0.5: tools in game mode. */
export interface GameToolsSettings {
  /** v0.5.1: default for NEW games and chats (the choice is made at creation). Turned on only through the warning. */
  enabled: boolean;
  /** When the warning was confirmed for `enabled` (0 = never). */
  confirmedAt: number;
  /** Max tool calls before each narration. */
  maxSteps: number;
  /** Built-in tools that read this game's memory / lorebook. */
  builtins: boolean;
  /** Also the installed tools (☰ → Tools). */
  installed: boolean;
}
export interface GameToolsSettingsChoice {
  /** v0.6.1: force a tool call in the research step ("auto" = the model decides). */
  toolChoice?: import("../chat/toolCommands").ToolChoice;
}

export const DEFAULT_GAME_TOOLS: GameToolsSettings = { enabled: false, confirmedAt: 0, maxSteps: 2, builtins: true, installed: false };

/** v0.5: visual novel mode. */
export interface VnSettings {
  enabled: boolean;
  /** Characters per dialogue page. */
  pageChars: number;
  /** Show avatars in the game's chat view too. */
  avatarsInChat: boolean;
}
export const DEFAULT_VN_SETTINGS: VnSettings = { enabled: false, pageChars: 320, avatarsInChat: true };

/** v0.5.1: avatar driven by the model (tags in its text) and its motion. */
export interface AvatarSettings {
  /** Ask the model for [expr:…] / [anim:…] tags and use them (falls back to the keyword classifier). */
  modelControl: boolean;
  /** Idle breathing / blinking, talking movement and gestures. */
  motion: boolean;
  /** v0.6.1: use the 3D (VRM) avatar when the character has a .vrm. */
  use3d?: boolean;
}
export const DEFAULT_AVATAR_SETTINGS: AvatarSettings = { modelControl: true, motion: true, use3d: true };

/** v0.5: LAN sync. */
export interface SyncSettings {
  port: number;
  /** Device name shown to the other device. */
  deviceName: string;
  /** Last host used as a client. */
  lastHost: string;
}
export const DEFAULT_SYNC_SETTINGS: SyncSettings = { port: 8765, deviceName: "", lastHost: "" };
import { DEFAULT_VOICE_SETTINGS, type VoiceSettings } from "../voice/types";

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
  /** v0.4 detailed samplers (neutral value = not sent). */
  samplers: SamplerSettings;
}

export interface SamplerSettings {
  /** 1 = off. */
  topP: number;
  /** 0 = off. */
  topK: number;
  /** 0 = off (or 0.03 from samplerExtras). */
  minP: number;
  /** 1 = off. */
  repeatPenalty: number;
  /** 0 = off. */
  presencePenalty: number;
  /** 0 = off. */
  frequencyPenalty: number;
  /** -1 = random. */
  seed: number;
}

export const NEUTRAL_SAMPLERS: SamplerSettings = {
  topP: 1,
  topK: 0,
  minP: 0,
  repeatPenalty: 1,
  presencePenalty: 0,
  frequencyPenalty: 0,
  seed: -1,
};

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
  samplers: SamplerSettings;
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
  /** Phase 3: image generation. */
  images: ImageSettings;
  /** Phase 3: text to speech / speech to text. */
  voice: VoiceSettings;
  /** SAF folder (e.g. Download) chosen for exported games. */
  exportDirUri: string;
  /** Branching: checkpoints kept per branch. */
  maxCheckpoints: number;
  /** v0.5: RAG / vector memory. */
  rag: RagSettings;
  /** v0.5: tools in game mode (a research step before the narration). */
  gameTools: GameToolsSettings & GameToolsSettingsChoice;
  /** v0.5: visual novel mode. */
  vn: VnSettings;
  avatar: AvatarSettings;
  /** v0.6: Director Mode. */
  director: DirectorSettings;
  /** v0.6.1: persistent Chat / Agent memory (user + per character). */
  chatMemory: import("../chat/memory").ChatMemorySettings;
  /** v0.6: automatic backups. */
  backup: BackupSettings;
  /** v0.6: theme, accent, text size, fonts, VN layout. */
  appearance: AppearanceSettings;
  /** v0.5: LAN sync (this device as a server / client). */
  sync: SyncSettings;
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
    samplers: NEUTRAL_SAMPLERS,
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
    samplers: NEUTRAL_SAMPLERS,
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
    samplers: { ...NEUTRAL_SAMPLERS, minP: 0.03 },
  },
  memory: DEFAULT_MEMORY_SETTINGS,
  images: DEFAULT_IMAGE_SETTINGS,
  voice: DEFAULT_VOICE_SETTINGS,
  exportDirUri: "",
  maxCheckpoints: 60,
  rag: DEFAULT_RAG_SETTINGS,
  gameTools: DEFAULT_GAME_TOOLS,
  vn: DEFAULT_VN_SETTINGS,
  avatar: DEFAULT_AVATAR_SETTINGS,
  director: DEFAULT_DIRECTOR_SETTINGS,
  chatMemory: DEFAULT_CHAT_MEMORY_SETTINGS,
  backup: DEFAULT_BACKUP_SETTINGS,
  appearance: DEFAULT_APPEARANCE,
  sync: DEFAULT_SYNC_SETTINGS,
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
          api: { ...current.api, ...(p.api ?? {}), samplers: { ...current.api.samplers, ...(p.api?.samplers ?? {}) } },
          lan: { ...current.lan, ...(p.lan ?? {}), samplers: { ...current.lan.samplers, ...(p.lan?.samplers ?? {}) } },
          device: { ...current.device, ...(p.device ?? {}), samplers: { ...current.device.samplers, ...(p.device?.samplers ?? {}) } },
          memory: { ...current.memory, ...(p.memory ?? {}) },
          images: { ...current.images, ...(p.images ?? {}) },
          voice: { ...current.voice, ...(p.voice ?? {}) },
          rag: { ...current.rag, ...(p.rag ?? {}) },
          gameTools: normalizeToolsDefault({ ...current.gameTools, ...(p.gameTools ?? {}) }),
          vn: { ...current.vn, ...(p.vn ?? {}) },
          avatar: { ...current.avatar, ...(p.avatar ?? {}) },
          director: { ...current.director, ...(p.director ?? {}) },
          chatMemory: { ...current.chatMemory, ...(p.chatMemory ?? {}) },
          backup: { ...current.backup, ...(p.backup ?? {}) },
          appearance: migrateAppearance(p.appearance), // v0.7.0: new default theme unless one was picked
          sync: { ...current.sync, ...(p.sync ?? {}) },
        };
      },
    },
  ),
);

export function getSettings(): SettingsState {
  return useSettings.getState();
}
