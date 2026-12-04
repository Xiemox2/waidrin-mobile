// SPDX-License-Identifier: AGPL-3.0-or-later
// Abstraction for on-device ("embedded") inference runtimes.
//
// Phase 0 ships one runtime: llama.cpp through llama.rn. The interface exists so that
// other runtimes (a newer/custom llama.cpp build, a Qualcomm QNN/Hexagon runtime,
// MLC, ...) can be plugged in later without touching the game engine.

import type { Backend } from "@waidrin/engine";
import type { DeviceBackendConfig } from "../../settings/store";

export interface RuntimeInfo {
  id: string;
  name: string;
  /** Human-readable version of the underlying engine (e.g. llama.cpp build number). */
  version: string;
  available: boolean;
  reason?: string;
}

export interface DeviceModelInfo {
  description: string;
  architecture: string;
  parameters: number;
  sizeBytes: number;
  /** > 0 for Mixture-of-Experts models (from the GGUF metadata `<arch>.expert_count`). */
  expertCount: number;
  expertUsedCount: number;
  gpu: boolean;
  devices: string[];
  /** Number of LoRA adapters applied. */
  loras: number;
}

export interface OnDeviceBackend extends Backend {
  /** Loads the model if needed. */
  ensureLoaded(onProgress?: (progress: number) => void): Promise<void>;
  /** Frees the model from memory. */
  unload(): Promise<void>;
  isLoaded(): boolean;
  /** Details of the loaded model, if any. */
  modelInfo(): DeviceModelInfo | null;
  /**
   * Raw chat completion for Chat / Agent mode (messages, optional OpenAI-style `tools`
   * through the model's Jinja chat template, optional JSON schema).
   */
  chatCompletion(
    request: { messages: unknown[]; tools?: unknown[]; jsonSchema?: Record<string, unknown>; toolChoice?: unknown },
    onText: (visibleText: string) => void,
    signal: AbortSignal,
  ): Promise<{ content: string; toolCalls: { id?: string; name: string; arguments: string }[] }>;
}

export interface OnDeviceRuntime {
  info(): RuntimeInfo;
  createBackend(getConfig: () => DeviceBackendConfig): OnDeviceBackend;
}
