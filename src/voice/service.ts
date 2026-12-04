// SPDX-License-Identifier: AGPL-3.0-or-later
// Text to speech: the phone's TTS engine (expo-speech) or an OpenAI-compatible speech
// server on the LAN (e.g. Kokoro-FastAPI: POST /v1/audio/speech → mp3, played with
// expo-audio). Local Kokoro inside the app (sherpa-onnx) is not integrated yet.

import { stripAvatarTags } from "../avatar/tags";
import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import { fetch as expoFetch } from "expo/fetch";
import * as FileSystem from "expo-file-system/legacy";
import * as Speech from "expo-speech";
import { bytesToBase64 } from "../game/cards";
import { getSettings } from "../settings/store";
import { buildSpeechRequest, cleanForSpeech, splitForSpeech } from "./types";

let player: AudioPlayer | null = null;
let generation = 0;

const speechLang = (lang: string) => (lang === "es" ? "es-MX" : "en-US");

export async function stopSpeaking(): Promise<void> {
  generation++;
  await Speech.stop().catch(() => undefined);
  if (player) {
    try {
      player.pause();
      player.remove();
    } catch {
      // already released
    }
    player = null;
  }
}

export async function speak(text: string, lang: string): Promise<void> {
  const v = getSettings().voice;
  if (v.tts === "off") return;
  await stopSpeaking();
  const my = generation;
  const clean = cleanForSpeech(stripAvatarTags(text));
  if (!clean) return;
  if (v.tts === "system") {
    for (const part of splitForSpeech(clean)) {
      Speech.speak(part, { language: speechLang(lang), rate: v.rate, pitch: v.pitch, voice: v.systemVoice || undefined });
    }
    return;
  }
  const { url, body } = buildSpeechRequest(v, clean.slice(0, 4000));
  const response = await expoFetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`TTS HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (my !== generation) return;
  const uri = `${FileSystem.cacheDirectory}tts-${Date.now()}.mp3`;
  await FileSystem.writeAsStringAsync(uri, bytesToBase64(bytes), { encoding: FileSystem.EncodingType.Base64 });
  if (my !== generation) return;
  player = createAudioPlayer({ uri });
  player.play();
}

export async function systemVoices(lang: string): Promise<{ id: string; name: string }[]> {
  const prefix = lang === "es" ? "es" : "en";
  const voices = await Speech.getAvailableVoicesAsync().catch(() => []);
  return voices.filter((x) => x.language.toLowerCase().startsWith(prefix)).map((x) => ({ id: x.identifier, name: `${x.name} (${x.language})` }));
}
