// SPDX-License-Identifier: AGPL-3.0-or-later
// On-device inference with llama.cpp via llama.rn (https://github.com/mybigday/llama.rn).
//
// "Updatable llama.cpp": the llama.cpp version is the one bundled in the llama.rn
// package. Updating it means bumping `llama.rn` in package.json and rebuilding the APK
// (CI does this automatically). The runtime interface allows swapping in another build.
//
// Phase 2:
// - text LoRA adapters (GGUF) via `applyLoraAdapters` / `removeLoraAdapters`, each with a scale;
//   changing only the LoRAs does not reload the model.
// - MoE models (Qwen3-30B-A3B, OLMoE, Granite MoE...) load like any GGUF; `n_cpu_moe` and
//   `use_mmap` are exposed, and the expert count is read from the GGUF metadata.
// v0.4.1: every completion goes through the device gate (gate.ts), so the model can be
//   freed while Local Dream / Nightmare generate an image and is not reloaded meanwhile.

import { BackendAbortError, BaseBackend, type GenerationRequest, type StructuredOutputMode } from "@waidrin/engine";
import { llamaRnSamplerParams } from "../../settings/samplers";
import { type DeviceBackendConfig, NEUTRAL_SAMPLERS } from "../../settings/store";
import { markEngineLoaded, smokeTestDone } from "../../engine/session";
import { enterDevice } from "./gate";
import type { DeviceModelInfo, OnDeviceBackend, OnDeviceRuntime, RuntimeInfo } from "./types";

// biome-ignore lint/suspicious/noExplicitAny: lazily loaded native module
type LlamaModule = any;
// biome-ignore lint/suspicious/noExplicitAny: llama.rn context
type LlamaContext = any;

let cachedModule: LlamaModule | null | undefined;
let loadError = "";

function loadModule(): LlamaModule | null {
  if (cachedModule !== undefined) return cachedModule;
  try {
    // Lazy require so the app still runs (API/LAN) if the native module is missing.
    cachedModule = require("llama.rn");
  } catch (error) {
    loadError = error instanceof Error ? error.message : String(error);
    cachedModule = null;
  }
  return cachedModule;
}

class LlamaRnBackend extends BaseBackend implements OnDeviceBackend {
  private context: LlamaContext | null = null;
  private loadedKey = "";
  private loraKey = "";
  private info: DeviceModelInfo | null = null;
  private loading: Promise<void> | null = null;

  constructor(private readonly getConfig: () => DeviceBackendConfig) {
    super();
  }

  protected getNarrationParams() {
    const c = this.getConfig();
    return { temperature: c.temperature, dry_multiplier: 0.8, ...llamaRnSamplerParams(c.samplers ?? { ...NEUTRAL_SAMPLERS, minP: 0.03 }) };
  }

  protected getGenerationParams() {
    const c = this.getConfig();
    return { temperature: Math.max(0, c.temperature - 0.1) };
  }

  protected getStructuredMode(): StructuredOutputMode {
    // llama.rn converts JSON schemas into grammars natively.
    return "json_schema";
  }

  isLoaded(): boolean {
    return this.context !== null;
  }

  modelInfo(): DeviceModelInfo | null {
    return this.info;
  }

  private configKey(c: DeviceBackendConfig): string {
    return [c.modelPath, c.contextLength, c.gpuLayers, c.useHtp, c.threads, c.nCpuMoe ?? 0, c.useMmap ?? true].join("|");
  }

  private activeLoras(c: DeviceBackendConfig): { path: string; scaled: number }[] {
    return (c.loras ?? []).filter((l) => l.enabled && l.uri).map((l) => ({ path: l.uri, scaled: l.scale }));
  }

  /** Applies the enabled LoRA adapters if they changed (no model reload needed). */
  private async syncLoras(config: DeviceBackendConfig): Promise<void> {
    const ctx = this.context;
    if (!ctx) return;
    const loras = this.activeLoras(config);
    const key = JSON.stringify(loras);
    if (key === this.loraKey) return;
    if (this.loraKey && this.loraKey !== "[]") await ctx.removeLoraAdapters();
    if (loras.length > 0) await ctx.applyLoraAdapters(loras);
    this.loraKey = key;
    if (this.info) this.info = { ...this.info, loras: loras.length };
  }

  async ensureLoaded(onProgress?: (progress: number) => void): Promise<void> {
    const config = this.getConfig();
    const key = this.configKey(config);
    if (this.context && this.loadedKey === key) {
      await this.syncLoras(config);
      return;
    }
    if (this.loading) return this.loading;

    this.loading = (async () => {
      const llama = loadModule();
      if (!llama) throw new Error(`llama.rn is not available: ${loadError}`);
      if (!config.modelPath) throw new Error("No on-device model selected");

      if (this.context) {
        await this.unload();
      }

      const params: Record<string, unknown> = {
        model: config.modelPath,
        n_ctx: config.contextLength,
        n_gpu_layers: config.gpuLayers,
        use_mlock: false,
      };
      if (config.threads > 0) params.n_threads = config.threads;
      if (config.useHtp) params.devices = ["HTP*"];
      // MoE: keep the expert tensors of the first N layers on the CPU (only matters when offloading).
      if ((config.nCpuMoe ?? 0) > 0) params.n_cpu_moe = config.nCpuMoe;
      params.use_mmap = config.useMmap ?? true;

      await smokeTestDone(); // v0.7.0: never load the engine before its startup check finished
      this.context = await llama.initLlama(params, onProgress);
      markEngineLoaded();
      this.loadedKey = key;
      this.loraKey = "";
      this.info = readModelInfo(this.context);
      await this.syncLoras(config);
    })();

    try {
      await this.loading;
    } finally {
      this.loading = null;
    }
  }

  async unload(): Promise<void> {
    const ctx = this.context;
    this.context = null;
    this.loadedKey = "";
    this.loraKey = "";
    this.info = null;
    if (ctx) await ctx.release();
  }

  /** Chat / Agent mode: llama.rn formats `tools` with the model's Jinja template and parses tool calls. */
  async chatCompletion(
    request: { messages: unknown[]; tools?: unknown[]; jsonSchema?: Record<string, unknown>; toolChoice?: unknown },
    onText: (visibleText: string) => void,
    signal: AbortSignal,
  ) {
    const leave = await enterDevice();
    try {
      return await this.chatCompletionInner(request, onText, signal);
    } finally {
      leave();
    }
  }

  private async chatCompletionInner(
    request: { messages: unknown[]; tools?: unknown[]; jsonSchema?: Record<string, unknown>; toolChoice?: unknown },
    onText: (visibleText: string) => void,
    signal: AbortSignal,
  ): Promise<{ content: string; toolCalls: { id?: string; name: string; arguments: string }[] }> {
    await this.ensureLoaded();
    if (signal.aborted) throw new BackendAbortError();
    const ctx = this.context;
    const config = this.getConfig();
    const params: Record<string, unknown> = {
      messages: request.messages,
      n_predict: config.maxTokens,
      temperature: config.temperature,
      ...llamaRnSamplerParams(config.samplers ?? { ...NEUTRAL_SAMPLERS, minP: 0.03 }),
      jinja: true,
    };
    if (request.tools && request.tools.length > 0) {
      params.tools = request.tools;
      // v0.6.1: a forced choice → "required" (a named tool arrives as the only tool offered).
      params.tool_choice = request.toolChoice && request.toolChoice !== "auto" ? "required" : "auto";
    }
    if (request.jsonSchema) {
      params.response_format = { type: "json_schema", json_schema: { strict: true, schema: request.jsonSchema } };
    }
    let raw = "";
    const onAbort = () => {
      ctx.stopCompletion().catch(() => undefined);
    };
    signal.addEventListener("abort", onAbort);
    try {
      const result = await ctx.completion(params, (data: { token?: string; content?: string }) => {
        if (typeof data?.content === "string") onText(data.content);
        else if (data?.token) {
          raw += data.token;
          onText(raw);
        }
      });
      if (signal.aborted) throw new BackendAbortError();
      const toolCalls = Array.isArray(result?.tool_calls)
        ? result.tool_calls
            .filter((c: { function?: { name?: string } }) => c?.function?.name)
            .map((c: { id?: string; function: { name: string; arguments?: string } }) => ({
              id: c.id,
              name: c.function.name,
              arguments: c.function.arguments || "{}",
            }))
        : [];
      return { content: String(result?.content ?? result?.text ?? ""), toolCalls };
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  }

  protected async *stream(request: GenerationRequest, signal: AbortSignal): AsyncGenerator<string> {
    const leave = await enterDevice();
    try {
      yield* this.streamInner(request, signal);
    } finally {
      leave();
    }
  }

  private async *streamInner(request: GenerationRequest, signal: AbortSignal): AsyncGenerator<string> {
    await this.ensureLoaded();
    if (signal.aborted) throw new BackendAbortError();
    const ctx = this.context;
    const config = this.getConfig();

    // Bridge llama.rn's token callback into an async generator.
    const queue: string[] = [];
    let wake: (() => void) | null = null;
    let finished = false;
    let failure: unknown = null;

    const params: Record<string, unknown> = {
      messages: [
        { role: "system", content: request.prompt.system },
        { role: "user", content: request.prompt.user },
      ],
      n_predict: config.maxTokens,
      ...request.params,
    };
    if (request.jsonSchema) {
      params.response_format = { type: "json_schema", json_schema: { strict: true, schema: request.jsonSchema } };
    }

    ctx
      .completion(params, (data: { token: string }) => {
        if (data?.token) {
          queue.push(data.token);
          wake?.();
        }
      })
      .then(() => {
        finished = true;
        wake?.();
      })
      .catch((error: unknown) => {
        failure = error;
        finished = true;
        wake?.();
      });

    const onAbort = () => {
      ctx.stopCompletion().catch(() => undefined);
    };
    signal.addEventListener("abort", onAbort);

    try {
      while (true) {
        if (queue.length > 0) {
          yield queue.shift() as string;
          continue;
        }
        if (finished) break;
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        wake = null;
      }
      if (signal.aborted) throw new BackendAbortError();
      if (failure) throw failure;
    } finally {
      signal.removeEventListener("abort", onAbort);
      // If the consumer stopped early, make sure the native completion stops too.
      if (!finished) ctx.stopCompletion().catch(() => undefined);
    }
  }
}

/** Reads model details (incl. Mixture-of-Experts metadata) from a llama.rn context. */
function readModelInfo(ctx: LlamaContext): DeviceModelInfo {
  const model = ctx?.model ?? {};
  const metadata: Record<string, unknown> = model.metadata ?? {};
  const find = (suffix: string): number | undefined => {
    for (const [k, v] of Object.entries(metadata)) {
      if (k.endsWith(suffix)) {
        const n = Number(v);
        if (Number.isFinite(n)) return n;
      }
    }
    return undefined;
  };
  const arch = typeof metadata["general.architecture"] === "string" ? (metadata["general.architecture"] as string) : "";
  return {
    description: String(model.desc ?? ""),
    architecture: arch,
    parameters: Number(model.nParams ?? 0),
    sizeBytes: Number(model.size ?? 0),
    expertCount: find(".expert_count") ?? 0,
    expertUsedCount: find(".expert_used_count") ?? 0,
    gpu: Boolean(ctx?.gpu),
    devices: Array.isArray(ctx?.devices) ? ctx.devices.map(String) : [],
    loras: 0,
  };
}

export const llamaRnRuntime: OnDeviceRuntime = {
  info(): RuntimeInfo {
    const llama = loadModule();
    if (!llama) {
      return { id: "llama.rn", name: "llama.cpp (llama.rn)", version: "-", available: false, reason: loadError };
    }
    const build = llama.BuildInfo ?? {};
    return {
      id: "llama.rn",
      name: "llama.cpp (llama.rn)",
      version: `llama.cpp b${build.number ?? "?"} (${String(build.commit ?? "").slice(0, 7)})`,
      available: true,
    };
  },
  createBackend(getConfig) {
    return new LlamaRnBackend(getConfig);
  },
};
