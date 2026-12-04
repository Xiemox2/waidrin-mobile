// SPDX-License-Identifier: AGPL-3.0-or-later
// On-device inference with llama.cpp via llama.rn (https://github.com/mybigday/llama.rn).
//
// "Updatable llama.cpp": the llama.cpp version is the one bundled in the llama.rn
// package. Updating it means bumping `llama.rn` in package.json and rebuilding the APK
// (CI does this automatically). The runtime interface allows swapping in another build.

import { BackendAbortError, BaseBackend, type GenerationRequest, type StructuredOutputMode } from "@waidrin/engine";
import type { DeviceBackendConfig } from "../../settings/store";
import type { OnDeviceBackend, OnDeviceRuntime, RuntimeInfo } from "./types";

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
  private loading: Promise<void> | null = null;

  constructor(private readonly getConfig: () => DeviceBackendConfig) {
    super();
  }

  protected getNarrationParams() {
    const c = this.getConfig();
    return { temperature: c.temperature, min_p: 0.03, dry_multiplier: 0.8 };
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

  private configKey(c: DeviceBackendConfig): string {
    return [c.modelPath, c.contextLength, c.gpuLayers, c.useHtp, c.threads].join("|");
  }

  async ensureLoaded(onProgress?: (progress: number) => void): Promise<void> {
    const config = this.getConfig();
    const key = this.configKey(config);
    if (this.context && this.loadedKey === key) return;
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

      this.context = await llama.initLlama(params, onProgress);
      this.loadedKey = key;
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
    if (ctx) await ctx.release();
  }

  protected async *stream(request: GenerationRequest, signal: AbortSignal): AsyncGenerator<string> {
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
