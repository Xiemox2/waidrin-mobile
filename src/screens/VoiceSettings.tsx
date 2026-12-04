// SPDX-License-Identifier: AGPL-3.0-or-later
// Voice settings (Phase 3): text to speech and speech to text.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, ScrollView, Text } from "react-native";
import { errorMessage } from "../components/confirm";
import { Button, Card, Field, Heading, Label, Muted, NumberField, Segmented, Toggle, UnusedNote } from "../components/ui";
import { voiceUnused } from "../settings/samplers";
import { useSettings } from "../settings/store";
import { colors, spacing } from "../theme";
import { speak, stopSpeaking, systemVoices } from "../voice/service";
import type { SttEngine, TtsEngine, VoiceSettings as Settings } from "../voice/types";

export default function VoiceSettings() {
  const { t, i18n } = useTranslation();
  const v = useSettings((x) => x.voice);
  const update = useSettings((x) => x.update);
  const set = (patch: Partial<Settings>) => update((x) => ({ voice: { ...x.voice, ...patch } }));
  const unused = voiceUnused(v);
  const lang = i18n.language.startsWith("es") ? "es" : "en";
  const [voices, setVoices] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    systemVoices(lang).then(setVoices);
  }, [lang]);

  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("voice.title")}</Heading>
      <Muted>{t("voice.hint")}</Muted>
      <Card>
        <Label>{t("voice.tts")}</Label>
        <Segmented<TtsEngine>
          value={v.tts}
          onChange={(tts) => set({ tts })}
          options={[
            { value: "off", label: t("voice.off") },
            { value: "system", label: t("voice.system") },
            { value: "http", label: t("voice.http") },
          ]}
        />
        <Toggle label={t("voice.autoRead")} value={v.autoRead} onChange={(autoRead) => set({ autoRead })} unused={unused.autoRead} />
        <NumberField label={t("voice.rate")} value={v.rate} float onChange={(rate) => set({ rate: Math.max(0.25, Math.min(3, rate)) })} unused={unused.rate} />
        <NumberField label={t("voice.pitch")} value={v.pitch} float onChange={(pitch) => set({ pitch: Math.max(0.5, Math.min(2, pitch)) })} unused={unused.pitch} />
        <Label>{t("voice.systemVoice")}</Label>
        <UnusedNote reason={unused.systemVoice} />
        {[{ id: "", name: t("voice.defaultVoice") }, ...voices].slice(0, 30).map((x) => (
          <Pressable key={x.id || "default"} onPress={() => set({ systemVoice: x.id })} style={{ paddingVertical: 6 }}>
            <Text style={{ color: v.systemVoice === x.id ? colors.gold : colors.text }}>
              {v.systemVoice === x.id ? "● " : "○ "}
              {x.name}
            </Text>
          </Pressable>
        ))}
        <Field label={t("voice.ttsUrl")} value={v.ttsUrl} onChangeText={(ttsUrl) => set({ ttsUrl })} keyboardType="url" unused={unused.ttsUrl} />
        <Field label={t("voice.ttsModel")} value={v.ttsModel} onChangeText={(ttsModel) => set({ ttsModel })} unused={unused.ttsModel} />
        <Field label={t("voice.ttsVoice")} value={v.ttsVoice} onChangeText={(ttsVoice) => set({ ttsVoice })} help={t("voice.ttsVoiceHelp")} unused={unused.ttsVoice} />
        <Button title={t("voice.test")} variant="secondary" onPress={() => speak(t("voice.sample"), lang).catch((e) => Alert.alert(t("voice.ttsError"), errorMessage(e)))} />
        <Button title={t("voice.stop")} variant="ghost" onPress={() => stopSpeaking()} />
      </Card>
      <Card>
        <Label>{t("voice.stt")}</Label>
        <Segmented<SttEngine>
          value={v.stt}
          onChange={(stt) => set({ stt })}
          options={[
            { value: "system", label: t("voice.system") },
            { value: "http", label: t("voice.http") },
          ]}
        />
        <Muted>{t("voice.sttHelp")}</Muted>
        <Field label={t("voice.sttUrl")} value={v.sttUrl} onChangeText={(sttUrl) => set({ sttUrl })} keyboardType="url" unused={unused.sttUrl} />
        <Field label={t("voice.sttModel")} value={v.sttModel} onChangeText={(sttModel) => set({ sttModel })} unused={unused.sttModel} />
      </Card>
      <Muted>{t("voice.kokoroNote")}</Muted>
      <Muted>{t("settingsDetail.legend")}</Muted>
    </ScrollView>
  );
}
