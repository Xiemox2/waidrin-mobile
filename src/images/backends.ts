// SPDX-License-Identifier: AGPL-3.0-or-later
// Image generation over HTTP (pure; fetch is injected):
// - Local Dream's backend server (`POST /generate`, SSE progress + base64 image). Local
//   Dream runs SD 1.5 / SDXL on the Snapdragon NPU (QNN); the app only talks to it.
// - AUTOMATIC1111-style WebUI API (`/sdapi/v1/txt2img`; Forge, SD.Next…), with LoRAs
//   (`<lora:name:weight>`), checkpoint override and hires-fix upscaling.
// - OpenAI-compatible `/images/generations` (b64_json).
// On-device SD inside this app is not implemented yet ("device" throws, see README).

import type { GeneratedImage, ImageFetch, ImageSettings } from "./types";

const trimUrl = (u: string) => u.trim().replace(/\/+$/, "");

export function fullPrompt(settings: ImageSettings, prompt: string): string {
  return [settings.stylePrompt.trim(), prompt.trim()].filter(Boolean).join(", ");
}

export function loraTags(settings: ImageSettings): string {
  return settings.loras
    .filter((l) => l.enabled && l.name.trim())
    .map((l) => `<lora:${l.name.trim()}:${Number.isFinite(l.weight) ? l.weight : 1}>`)
    .join(" ");
}

export function buildLocalDreamRequest(s: ImageSettings, prompt: string) {
  const body: Record<string, unknown> = {
    prompt: fullPrompt(s, prompt),
    negative_prompt: s.negativePrompt,
    steps: s.steps,
    cfg: s.cfg,
    width: s.width,
    height: s.height,
    output_format: "png",
    show_diffusion_process: false,
  };
  if (s.seed >= 0) body.seed = s.seed;
  if (s.sampler.trim()) body.scheduler = s.sampler.trim();
  return { url: `${trimUrl(s.localDreamUrl)}/generate`, body };
}

export function buildA1111Request(s: ImageSettings, prompt: string) {
  const tags = loraTags(s);
  const body: Record<string, unknown> = {
    prompt: [fullPrompt(s, prompt), tags].filter(Boolean).join(" "),
    negative_prompt: s.negativePrompt,
    steps: s.steps,
    cfg_scale: s.cfg,
    width: s.width,
    height: s.height,
    seed: s.seed,
    batch_size: 1,
    n_iter: 1,
  };
  if (s.sampler.trim()) body.sampler_name = s.sampler.trim();
  if (s.model.trim()) body.override_settings = { sd_model_checkpoint: s.model.trim() };
  if (s.scale > 1) {
    body.enable_hr = true;
    body.hr_scale = s.scale;
    body.hr_upscaler = s.upscaler || "Latent";
    body.denoising_strength = 0.4;
  }
  return { url: `${trimUrl(s.a1111Url)}/sdapi/v1/txt2img`, body };
}

export function buildOpenAIImageRequest(s: ImageSettings, prompt: string) {
  return {
    url: `${trimUrl(s.openaiUrl)}/images/generations`,
    body: { model: s.openaiModel, prompt: fullPrompt(s, prompt), n: 1, size: `${s.width}x${s.height}`, response_format: "b64_json" },
  };
}

/** Parses Local Dream's SSE stream text ("event: complete\ndata: {...}"). */
export function parseLocalDreamEvents(text: string, onProgress?: (step: number, total: number) => void): GeneratedImage | null {
  let result: GeneratedImage | null = null;
  for (const block of text.split(/\n\n+/)) {
    const data = block
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .join("");
    if (!data) continue;
    let ev: Record<string, unknown>;
    try {
      ev = JSON.parse(data);
    } catch {
      continue;
    }
    if (ev.type === "progress") onProgress?.(Number(ev.step), Number(ev.total_steps));
    else if (ev.type === "error") throw new Error(`Local Dream: ${String(ev.message ?? "error")}`);
    else if (ev.type === "complete") {
      const format = String(ev.format ?? "png");
      if (format !== "png" && format !== "jpeg") throw new Error(`Local Dream returned an unsupported format (${format})`);
      result = {
        base64: String(ev.image ?? ""),
        ext: format === "jpeg" ? "jpg" : "png",
        width: Number(ev.width ?? 0),
        height: Number(ev.height ?? 0),
        seed: typeof ev.seed === "number" ? ev.seed : undefined,
      };
    }
  }
  return result;
}

async function errorText(r: { status: number; text(): Promise<string> }): Promise<string> {
  const t = await r.text().catch(() => "");
  return `HTTP ${r.status}: ${t.slice(0, 300)}`;
}

/** Generates one image with the configured backend. */
export async function generateImage(
  s: ImageSettings,
  prompt: string,
  deps: { fetch: ImageFetch; apiKey?: string; signal?: AbortSignal; onProgress?: (step: number, total: number) => void },
): Promise<GeneratedImage> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (s.backend === "localdream") {
    const { url, body } = buildLocalDreamRequest(s, prompt);
    const r = await deps.fetch(url, { method: "POST", headers: { ...headers, Accept: "text/event-stream" }, body: JSON.stringify(body), signal: deps.signal });
    if (!r.ok) throw new Error(await errorText(r));
    let text = "";
    const reader = r.body?.getReader?.();
    if (reader) {
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          text += decoder.decode(value, { stream: true });
          // Report progress as it streams (only the small progress events are parsed here).
          const last = text.lastIndexOf("event: progress");
          if (last >= 0 && deps.onProgress) {
            const m = /"step":(\d+),"total_steps":(\d+)/.exec(text.slice(last));
            if (m) deps.onProgress(Number(m[1]), Number(m[2]));
          }
        }
      }
    } else text = await r.text();
    const img = parseLocalDreamEvents(text);
    if (!img?.base64) throw new Error("Local Dream did not return an image");
    return img;
  }
  if (s.backend === "a1111") {
    const { url, body } = buildA1111Request(s, prompt);
    const r = await deps.fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: deps.signal });
    if (!r.ok) throw new Error(await errorText(r));
    const data = JSON.parse(await r.text()) as { images?: string[]; info?: string };
    const b64 = data.images?.[0];
    if (!b64) throw new Error("The WebUI did not return an image");
    return { base64: b64.replace(/^data:image\/\w+;base64,/, ""), ext: "png", width: Math.round(s.width * Math.max(1, s.scale)), height: Math.round(s.height * Math.max(1, s.scale)) };
  }
  if (s.backend === "openai") {
    const { url, body } = buildOpenAIImageRequest(s, prompt);
    if (deps.apiKey) headers.Authorization = `Bearer ${deps.apiKey}`;
    const r = await deps.fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: deps.signal });
    if (!r.ok) throw new Error(await errorText(r));
    const data = JSON.parse(await r.text()) as { data?: { b64_json?: string; url?: string }[] };
    const b64 = data.data?.[0]?.b64_json;
    if (!b64) throw new Error(data.data?.[0]?.url ? "The server returned a URL instead of b64_json; it is not supported yet" : "No image in the response");
    return { base64: b64, ext: "png", width: s.width, height: s.height };
  }
  throw new Error("On-device image generation inside Waidrin Mobile is not available yet. Use Local Dream (same phone), a WebUI on your PC, or an images API.");
}

// --- prompts from the story --------------------------------------------------------

const clip = (t: string, n: number) => (t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, "")}`);

export function scenePrompt(location: { name: string; type: string; description: string }, worldName: string): string {
  return `${location.type} called ${location.name} in the world of ${worldName}, ${clip(location.description, 300)}, no people, scenery`;
}

export function characterPrompt(c: { name: string; gender: string; race: string; biography: string }): string {
  // Gender/race are engine placeholders for card characters; the biography is what matters.
  return `portrait of ${c.name}, ${clip(c.biography, 300)}, upper body, looking at viewer`;
}
