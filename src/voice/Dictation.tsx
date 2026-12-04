// SPDX-License-Identifier: AGPL-3.0-or-later
// 🎤 button: speech to text with Android's recognizer (expo-speech-recognition; works
// offline when the phone has the offline language pack) or an OpenAI-compatible
// transcription server on the LAN (whisper.cpp / faster-whisper: POST /v1/audio/transcriptions).

import { AudioModule, RecordingPresets, requestRecordingPermissionsAsync, useAudioRecorder } from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { useState } from "react";
import { Alert, Pressable, Text } from "react-native";
import i18n from "../i18n";
import { useSettings } from "../settings/store";
import { colors } from "../theme";

const sttLang = (lang: string) => (lang === "es" ? "es-MX" : "en-US");

export function DictationButton({ lang, onText }: { lang: string; onText: (text: string) => void }) {
  const stt = useSettings((s) => s.voice.stt);
  const [listening, setListening] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  useSpeechRecognitionEvent("result", (e) => {
    if (e.isFinal && e.results[0]?.transcript) onText(e.results[0].transcript);
  });
  useSpeechRecognitionEvent("end", () => setListening(false));
  useSpeechRecognitionEvent("error", (e) => {
    setListening(false);
    if (e.error !== "aborted" && e.error !== "no-speech") Alert.alert(i18n.t("voice.sttError"), e.message || e.error);
  });

  const fail = (e: unknown) => {
    setListening(false);
    Alert.alert(i18n.t("voice.sttError"), e instanceof Error ? e.message : String(e));
  };

  const toggle = async () => {
    try {
      if (stt === "system") {
        if (listening) {
          ExpoSpeechRecognitionModule.stop();
          return;
        }
        const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
        if (!perm.granted) throw new Error(i18n.t("voice.noMic"));
        ExpoSpeechRecognitionModule.start({ lang: sttLang(lang), interimResults: false, continuous: false });
        setListening(true);
        return;
      }
      // HTTP: record, then upload to the transcription server.
      if (!listening) {
        const perm = await requestRecordingPermissionsAsync();
        if (!perm.granted) throw new Error(i18n.t("voice.noMic"));
        await AudioModule.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        setListening(true);
        return;
      }
      await recorder.stop();
      setListening(false);
      const uri = recorder.uri;
      if (!uri) throw new Error("No recording");
      const v = useSettings.getState().voice;
      const res = await FileSystem.uploadAsync(`${v.sttUrl.trim().replace(/\/+$/, "")}/audio/transcriptions`, uri, {
        httpMethod: "POST",
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName: "file",
        parameters: { model: v.sttModel, language: lang === "es" ? "es" : "en", response_format: "json" },
      });
      FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
      if (res.status >= 300) throw new Error(`HTTP ${res.status}: ${res.body.slice(0, 200)}`);
      const text = (JSON.parse(res.body) as { text?: string }).text?.trim();
      if (text) onText(text);
    } catch (e) {
      fail(e);
    }
  };

  return (
    <Pressable onPress={toggle} hitSlop={8} accessibilityLabel={i18n.t("voice.dictate")} style={{ paddingHorizontal: 6, justifyContent: "center" }}>
      <Text style={{ fontSize: 22, color: listening ? colors.red : colors.gold }}>{listening ? "⏺" : "🎤"}</Text>
    </Pressable>
  );
}
