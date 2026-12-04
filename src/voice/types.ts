// SPDX-License-Identifier: AGPL-3.0-or-later
// Voice (Phase 3): text to speech and speech to text.

export type TtsEngine = "off" | "system" | "http";
export type SttEngine = "system" | "http";

export interface VoiceSettings {
  tts: TtsEngine;
  /** Read new narrations / replies aloud automatically. */
  autoRead: boolean;
  rate: number;
  pitch: number;
  /** System TTS voice identifier ("" = default for the language). */
  systemVoice: string;
  /** OpenAI-compatible speech server (Kokoro-FastAPI, …/v1). */
  ttsUrl: string;
  ttsModel: string;
  ttsVoice: string;
  stt: SttEngine;
  /** OpenAI-compatible transcription server (whisper.cpp / faster-whisper, …/v1). */
  sttUrl: string;
  sttModel: string;
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  tts: "system",
  autoRead: false,
  rate: 1,
  pitch: 1,
  systemVoice: "",
  ttsUrl: "http://192.168.1.100:8880/v1",
  ttsModel: "kokoro",
  ttsVoice: "ef_dora",
  stt: "system",
  sttUrl: "http://192.168.1.100:8080/v1",
  sttModel: "whisper-1",
};

/** Text without markdown, ready to be spoken. Pure. */
export function cleanForSpeech(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_~`#>]+/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/** Splits long text at sentence ends (system TTS has a ~4000 char limit). Pure. */
export function splitForSpeech(text: string, max = 3000): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const slice = rest.slice(0, max);
    const cut = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("\n"), slice.lastIndexOf("! "), slice.lastIndexOf("? "));
    const at = cut > max * 0.3 ? cut + 1 : max;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

export function buildSpeechRequest(s: VoiceSettings, text: string) {
  return {
    url: `${s.ttsUrl.trim().replace(/\/+$/, "")}/audio/speech`,
    body: { model: s.ttsModel, input: text, voice: s.ttsVoice, response_format: "mp3", speed: s.rate },
  };
}
