// SPDX-License-Identifier: AGPL-3.0-or-later
// Image generation settings (Phase 3): backend, model, LoRAs, size, sampler, scaler.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Image, ScrollView, View } from "react-native";
import { errorMessage } from "../components/confirm";
import { Button, Card, Field, Heading, Label, Muted, NumberField, Segmented, Toggle, UnusedNote } from "../components/ui";
import { testImageBackend, useImageQueue } from "../images/service";
import type { ImageBackendKind, ImageLora, ImageSettings as Settings } from "../images/types";
import { imageUnused } from "../settings/samplers";
import { useSettings } from "../settings/store";
import { colors, spacing } from "../theme";

export default function ImageSettings() {
  const { t } = useTranslation();
  const s = useSettings((x) => x.images);
  const update = useSettings((x) => x.update);
  const set = (patch: Partial<Settings>) => update((x) => ({ images: { ...x.images, ...patch } }));
  const unused = imageUnused(s);
  const queue = useImageQueue();
  const [testing, setTesting] = useState(false);
  const [preview, setPreview] = useState("");
  const [loraName, setLoraName] = useState("");
  const setLora = (i: number, patch: Partial<ImageLora>) => set({ loras: s.loras.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("images.title")}</Heading>
      <Muted>{t("images.hint")}</Muted>
      <Toggle label={t("images.enabled")} value={s.enabled} onChange={(enabled) => set({ enabled })} />
      <Toggle label={t("images.autoScenes")} value={s.autoScenes} onChange={(autoScenes) => set({ autoScenes })} />
      <Toggle label={t("images.autoCharacters")} value={s.autoCharacters} onChange={(autoCharacters) => set({ autoCharacters })} />

      <Card>
        <Label>{t("images.backend")}</Label>
        <Segmented<ImageBackendKind>
          value={s.backend}
          onChange={(backend) => set({ backend })}
          options={[
            { value: "localdream", label: "Local Dream" },
            { value: "a1111", label: "WebUI" },
            { value: "openai", label: "API" },
            { value: "device", label: t("images.device") },
          ]}
        />
        <Muted>{t(`images.help_${s.backend}`)}</Muted>
        {s.backend === "localdream" && <Field label={t("images.url")} value={s.localDreamUrl} onChangeText={(localDreamUrl) => set({ localDreamUrl })} keyboardType="url" />}
        {s.backend === "a1111" && <Field label={t("images.url")} value={s.a1111Url} onChangeText={(a1111Url) => set({ a1111Url })} keyboardType="url" />}
        {s.backend === "openai" && (
          <>
            <Field label={t("images.url")} value={s.openaiUrl} onChangeText={(openaiUrl) => set({ openaiUrl })} keyboardType="url" />
            <Field label={t("images.apiModel")} value={s.openaiModel} onChangeText={(openaiModel) => set({ openaiModel })} />
            <Toggle label={t("images.useApiKey")} value={s.useApiKey} onChange={(useApiKey) => set({ useApiKey })} />
          </>
        )}
        <Button
          title={t("images.test")}
          variant="secondary"
          loading={testing}
          disabled={s.backend === "device"}
          onPress={async () => {
            setTesting(true);
            try {
              setPreview(`${await testImageBackend()}?t=${Date.now()}`);
            } catch (e) {
              Alert.alert(t("common.error"), errorMessage(e));
            } finally {
              setTesting(false);
            }
          }}
        />
        {preview ? <Image source={{ uri: preview }} style={{ width: 160, height: 160, borderRadius: 8, alignSelf: "center" }} /> : null}
      </Card>

      <Card>
        <Field label={t("images.model")} value={s.model} onChangeText={(model) => set({ model })} placeholder={t("images.modelPlaceholder")} unused={unused.model} />
        <Label>{t("images.loras")}</Label>
        <UnusedNote reason={unused.loras} />
        {s.loras.map((l, i) => (
          <View key={`${l.name}-${i}`} style={{ borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: 6 }}>
            <Toggle label={l.name} value={l.enabled} onChange={(enabled) => setLora(i, { enabled })} />
            <NumberField label={t("lora.scale")} value={l.weight} float onChange={(weight) => setLora(i, { weight })} />
            <Button title={t("lora.remove")} variant="ghost" onPress={() => set({ loras: s.loras.filter((_, j) => j !== i) })} />
          </View>
        ))}
        <Field label={t("images.loraName")} value={loraName} onChangeText={setLoraName} placeholder="add_detail" />
        <Button
          title={t("images.addLora")}
          variant="ghost"
          disabled={!loraName.trim()}
          onPress={() => {
            set({ loras: [...s.loras, { name: loraName.trim(), weight: 0.8, enabled: true }] });
            setLoraName("");
          }}
        />
      </Card>

      <Card>
        <NumberField label={t("images.width")} value={s.width} onChange={(width) => set({ width: Math.max(64, Math.round(width / 8) * 8) })} />
        <NumberField label={t("images.height")} value={s.height} onChange={(height) => set({ height: Math.max(64, Math.round(height / 8) * 8) })} />
        <NumberField label={t("images.steps")} value={s.steps} onChange={(steps) => set({ steps: Math.max(1, Math.min(150, steps)) })} unused={unused.steps} />
        <NumberField label={t("images.cfg")} value={s.cfg} float onChange={(cfg) => set({ cfg })} unused={unused.cfg} />
        <Field label={t("images.sampler")} value={s.sampler} onChangeText={(sampler) => set({ sampler })} placeholder="DPM++ 2M / dpm / euler_a" unused={unused.sampler} />
        <NumberField label={t("images.seed")} value={s.seed} onChange={(seed) => set({ seed })} unused={unused.seed} />
        <NumberField label={t("images.scale")} value={s.scale} float onChange={(scale) => set({ scale: Math.max(1, Math.min(4, scale)) })} unused={unused.scale} />
        <Field label={t("images.upscaler")} value={s.upscaler} onChangeText={(upscaler) => set({ upscaler })} unused={unused.upscaler} />
        <Field label={t("images.stylePrompt")} value={s.stylePrompt} onChangeText={(stylePrompt) => set({ stylePrompt })} multiline />
        <Field label={t("images.negative")} value={s.negativePrompt} onChangeText={(negativePrompt) => set({ negativePrompt })} multiline unused={unused.negativePrompt} />
      </Card>
      {queue.running ? <Muted>{t("images.queue", { subject: queue.running, step: queue.step, total: queue.total, pending: queue.pending })}</Muted> : null}
      {queue.lastError ? <UnusedNote reason={`${t("images.lastError")}: ${queue.lastError}`} /> : null}
      <Muted>{t("settingsDetail.legend")}</Muted>
    </ScrollView>
  );
}
