// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Text, View } from "react-native";
import { activateBackend, getDeviceBackend } from "../backends";
import { getRuntime } from "../backends/device/registry";
import { deleteModel, downloadModel, formatSize, importModel, listModels, type ModelFile } from "../backends/device/models";
import { createHttpBackendFor } from "../backends/http";
import { confirmDestructive } from "../components/confirm";
import { Button, Card, Field, Label, Muted, NumberField, Segmented, Toggle, styles } from "../components/ui";
import { backendUnused, type Unused } from "../settings/samplers";
import { saveSecret, type SecretId, useSecrets } from "../settings/secrets";
import {
  type BackendKind,
  type HttpBackendConfig,
  LAN_PRESET_DEFAULTS,
  type LanPreset,
  type LoraConfig,
  NEUTRAL_SAMPLERS,
  type SamplerSettings,
  useSettings,
} from "../settings/store";
import { colors } from "../theme";

function errorText(error: unknown, fallback: string): string {
  const m = error instanceof Error ? error.message : String(error);
  return m || fallback;
}

/** v0.4 detailed samplers; a red dot marks the ones the current backend ignores. */
function SamplerEditor({ value, onChange, unused }: { value: SamplerSettings; onChange: (s: SamplerSettings) => void; unused: Unused }) {
  const { t } = useTranslation();
  const v = { ...NEUTRAL_SAMPLERS, ...value };
  const set = (patch: Partial<SamplerSettings>) => onChange({ ...v, ...patch });
  return (
    <View>
      <Label>{t("settingsDetail.samplers")}</Label>
      <Muted>{t("settingsDetail.samplersHelp")}</Muted>
      <NumberField label="top_p (1 = off)" float value={v.topP} onChange={(topP) => set({ topP: Math.max(0, Math.min(1, topP)) })} unused={unused.topP} />
      <NumberField label="top_k (0 = off)" value={v.topK} onChange={(topK) => set({ topK: Math.max(0, Math.round(topK)) })} unused={unused.topK} />
      <NumberField label="min_p (0 = off)" float value={v.minP} onChange={(minP) => set({ minP: Math.max(0, Math.min(1, minP)) })} unused={unused.minP} />
      <NumberField label="repeat_penalty (1 = off)" float value={v.repeatPenalty} onChange={(repeatPenalty) => set({ repeatPenalty })} unused={unused.repeatPenalty} />
      <NumberField label="presence_penalty (0 = off)" float value={v.presencePenalty} onChange={(presencePenalty) => set({ presencePenalty })} unused={unused.presencePenalty} />
      <NumberField label="frequency_penalty (0 = off)" float value={v.frequencyPenalty} onChange={(frequencyPenalty) => set({ frequencyPenalty })} unused={unused.frequencyPenalty} />
      <NumberField label={t("settingsDetail.seed")} value={v.seed} onChange={(seed) => set({ seed: Math.round(seed) })} unused={unused.seed} />
      <Muted>{t("settingsDetail.legend")}</Muted>
    </View>
  );
}

function HttpConfigEditor({ kind }: { kind: SecretId }) {
  const { t } = useTranslation();
  const config = useSettings((s) => (kind === "api" ? s.api : s.lan));
  const lanPreset = useSettings((s) => s.lan.preset);
  const update = useSettings((s) => s.update);
  const storedKey = useSecrets((s) => s.keys[kind]);
  const [keyDraft, setKeyDraft] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<string[]>([]);

  const set = (patch: Partial<HttpBackendConfig>) => {
    update((s) => (kind === "api" ? { api: { ...s.api, ...patch } } : { lan: { ...s.lan, ...patch } }));
    activateBackend();
  };

  const commitKey = async () => {
    if (keyDraft.trim()) {
      await saveSecret(kind, keyDraft);
      setKeyDraft("");
    }
  };

  const test = async () => {
    setBusy(true);
    setStatus(null);
    try {
      await commitKey();
      const backend = createHttpBackendFor(config, keyDraft.trim() || storedKey);
      const ids = await backend.listModels();
      setModels(ids.slice(0, 50));
      setStatus({ ok: true, text: `${t("backend.connectionOk")} — ${t("backend.modelsFound", { count: ids.length })}` });
    } catch (error) {
      setStatus({ ok: false, text: errorText(error, t("common.unknownError")) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      {kind === "lan" && (
        <>
          <Label>{t("backend.preset")}</Label>
          <Segmented<LanPreset>
            value={lanPreset}
            onChange={(preset) => {
              update((s) => ({ lan: { ...s.lan, ...LAN_PRESET_DEFAULTS[preset], preset } }));
              activateBackend();
            }}
            options={[
              { value: "llamacpp", label: t("backend.presetLlamacpp") },
              { value: "koboldcpp", label: t("backend.presetKoboldcpp") },
              { value: "openai", label: t("backend.presetOpenai") },
            ]}
          />
        </>
      )}
      <Field
        key={`${kind}-url-${kind === "lan" ? lanPreset : ""}`}
        label={t("backend.baseUrl")}
        defaultValue={config.baseUrl}
        keyboardType="url"
        onEndEditing={(e) => set({ baseUrl: e.nativeEvent.text.trim() })}
      />
      <Field
        label={t("backend.apiKey")}
        value={keyDraft}
        onChangeText={setKeyDraft}
        onEndEditing={commitKey}
        secureTextEntry
        placeholder={storedKey ? "••••••••" : kind === "lan" ? t("backend.optional") : "sk-…"}
        help={storedKey ? t("backend.apiKeyStored") : t("backend.apiKeyHelp")}
      />
      <Field
        key={`${kind}-model-${config.model}`}
        label={t("backend.model")}
        defaultValue={config.model}
        onEndEditing={(e) => set({ model: e.nativeEvent.text.trim() })}
        placeholder={kind === "api" ? "mistralai/mistral-small-3.2-24b-instruct" : t("backend.optional")}
      />
      {models.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
          {models.map((m) => (
            <Text
              key={m}
              onPress={() => set({ model: m })}
              style={[styles.segment, styles.segmentText, m === config.model && { backgroundColor: colors.gold, color: "#1b140c" }]}
            >
              {m}
            </Text>
          ))}
        </View>
      )}
      <Button title={t("backend.testConnection")} variant="secondary" onPress={test} loading={busy} />
      {status && <Text style={{ color: status.ok ? colors.lime : colors.red, marginVertical: 6 }}>{status.text}</Text>}

      <Toggle label={t("backend.advanced")} value={advanced} onChange={setAdvanced} />
      {advanced && (
        <View>
          <Label>{t("backend.structuredMode")}</Label>
          <Segmented
            value={config.structuredMode}
            onChange={(structuredMode) => set({ structuredMode })}
            options={[
              { value: "json_schema", label: t("backend.structuredJsonSchema") },
              { value: "json_object", label: t("backend.structuredJsonObject") },
              { value: "prompt", label: t("backend.structuredPrompt") },
            ]}
          />
          <Label>{t("backend.tokenLimitParam")}</Label>
          <Segmented
            value={config.tokenLimitParam}
            onChange={(tokenLimitParam) => set({ tokenLimitParam })}
            options={[
              { value: "max_tokens", label: "max_tokens" },
              { value: "max_completion_tokens", label: "max_completion_tokens" },
              { value: "both", label: "both" },
            ]}
          />
          <NumberField label={t("backend.maxTokens")} value={config.maxTokens} onChange={(maxTokens) => set({ maxTokens })} />
          <NumberField
            label={t("backend.contextLength")}
            value={config.contextLength}
            onChange={(contextLength) => set({ contextLength })}
          />
          <NumberField
            label={t("backend.temperature")}
            float
            value={config.temperature}
            onChange={(temperature) => set({ temperature })}
          />
          <Toggle
            label={t("backend.samplerExtras")}
            value={config.samplerExtras}
            onChange={(samplerExtras) => set({ samplerExtras })}
            unused={backendUnused(kind, config).samplerExtras}
          />
          <SamplerEditor value={config.samplers} onChange={(samplers) => set({ samplers })} unused={backendUnused(kind, config)} />
        </View>
      )}
    </View>
  );
}

/** Text LoRA adapters (GGUF) for the on-device model. */
function LoraEditor() {
  const { t } = useTranslation();
  const loras = useSettings((s) => s.device.loras);
  const update = useSettings((s) => s.update);
  const [files, setFiles] = useState<ModelFile[]>([]);
  const [url, setUrl] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");

  const setLoras = (next: LoraConfig[]) => update((s) => ({ device: { ...s.device, loras: next } }));

  const refresh = async () => {
    try {
      const list = await listModels("loras");
      setFiles(list);
      // Drop configs whose file is gone.
      const uris = new Set(list.map((f) => f.uri));
      const current = useSettings.getState().device.loras;
      if (current.some((l) => !uris.has(l.uri))) setLoras(current.filter((l) => uris.has(l.uri)));
    } catch (e) {
      setError(errorText(e, t("common.unknownError")));
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: run once
  useEffect(() => {
    refresh();
  }, []);

  const configFor = (f: ModelFile): LoraConfig => loras.find((l) => l.uri === f.uri) ?? { uri: f.uri, name: f.name, scale: 1, enabled: false };
  const patch = (f: ModelFile, p: Partial<LoraConfig>) => {
    const others = loras.filter((l) => l.uri !== f.uri);
    setLoras([...others, { ...configFor(f), ...p }]);
  };

  return (
    <View style={{ marginTop: 8 }}>
      <Label>{t("lora.title")}</Label>
      <Muted>{t("lora.help")}</Muted>
      {files.length === 0 && <Muted>{t("lora.none")}</Muted>}
      {files.map((f) => {
        const c = configFor(f);
        return (
          <Card key={f.uri} style={{ padding: 10, marginTop: 6 }}>
            <Toggle label={`${f.name} (${formatSize(f.size)})`} value={c.enabled} onChange={(enabled) => patch(f, { enabled })} />
            <NumberField
              key={`${f.uri}-${c.scale}`}
              label={t("lora.scale")}
              float
              value={c.scale}
              onChange={(scale) => patch(f, { scale: Math.max(-4, Math.min(4, scale)) })}
            />
            <Button
              title={t("backend.deviceDelete")}
              variant="ghost"
              onPress={() =>
                confirmDestructive(t("backend.deviceDelete"), t("lora.deleteConfirm", { name: f.name }), async () => {
                  setLoras(loras.filter((l) => l.uri !== f.uri));
                  await deleteModel(f.uri);
                  refresh();
                })
              }
            />
          </Card>
        );
      })}
      <Field label={t("lora.download")} value={url} onChangeText={setUrl} placeholder="https://huggingface.co/.../resolve/main/lora.gguf" />
      <Button
        title={progress !== null ? t("backend.deviceDownloading", { progress }) : t("backend.deviceDownload")}
        variant="secondary"
        disabled={!url.trim() || progress !== null}
        onPress={async () => {
          setError("");
          setProgress(0);
          try {
            await downloadModel(url.trim(), (fraction) => setProgress(Math.round(fraction * 100)), "loras").promise;
            setUrl("");
          } catch (e) {
            setError(errorText(e, t("common.unknownError")));
          } finally {
            setProgress(null);
            refresh();
          }
        }}
      />
      <Button
        title={t("lora.import")}
        variant="secondary"
        onPress={async () => {
          try {
            await importModel("loras");
          } catch (e) {
            setError(errorText(e, t("common.unknownError")));
          }
          refresh();
        }}
      />
      {error ? <Text style={{ color: colors.red }}>{error}</Text> : null}
    </View>
  );
}

function DeviceConfigEditor() {
  const { t } = useTranslation();
  const device = useSettings((s) => s.device);
  const deviceUnused = backendUnused("device", device, getDeviceBackend().modelInfo());
  const update = useSettings((s) => s.update);
  const [models, setModels] = useState<ModelFile[]>([]);
  const [url, setUrl] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const info = getRuntime(device.runtime).info();

  const set = (patch: Partial<typeof device>) => {
    update((s) => ({ device: { ...s.device, ...patch } }));
    activateBackend();
  };

  const refresh = async () => {
    try {
      setModels(await listModels());
    } catch (error) {
      setMessage({ ok: false, text: errorText(error, t("common.unknownError")) });
    }
    setLoaded(getDeviceBackend().isLoaded());
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: run once
  useEffect(() => {
    refresh();
  }, []);

  const download = async () => {
    if (!url.trim()) return;
    setMessage(null);
    setProgress(0);
    try {
      const task = downloadModel(url.trim(), (f) => setProgress(Math.round(f * 100)));
      const path = await task.promise;
      set({ modelPath: path });
      setUrl("");
    } catch (error) {
      setMessage({ ok: false, text: errorText(error, t("common.unknownError")) });
    } finally {
      setProgress(null);
      refresh();
    }
  };

  const doImport = async () => {
    setBusy(true);
    try {
      const path = await importModel();
      if (path) set({ modelPath: path });
    } catch (error) {
      setMessage({ ok: false, text: errorText(error, t("common.unknownError")) });
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const loadNow = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await getDeviceBackend().ensureLoaded();
      const mi = getDeviceBackend().modelInfo();
      const details = mi
        ? [
            mi.description || mi.architecture,
            mi.expertCount > 0 ? t("moe.detected", { count: mi.expertCount, used: mi.expertUsedCount }) : "",
            mi.loras > 0 ? `LoRA × ${mi.loras}` : "",
            mi.devices.length ? mi.devices.join(", ") : "",
          ]
            .filter(Boolean)
            .join(" · ")
        : "";
      setMessage({ ok: true, text: details ? `${t("backend.deviceLoaded")} — ${details}` : t("backend.deviceLoaded") });
    } catch (error) {
      setMessage({ ok: false, text: errorText(error, t("common.unknownError")) });
    } finally {
      setBusy(false);
      setLoaded(getDeviceBackend().isLoaded());
    }
  };

  return (
    <View>
      <Label>{t("backend.deviceRuntime")}</Label>
      <Text style={[styles.text, { marginBottom: 8 }]}>
        {info.name} — {info.version}
      </Text>
      {!info.available && <Text style={{ color: colors.red, marginBottom: 8 }}>{t("backend.deviceRuntimeUnavailable")}</Text>}

      <Label>{t("backend.deviceModels")}</Label>
      {models.length === 0 && <Muted>{t("backend.deviceNoModels")}</Muted>}
      {models.map((m) => (
        <Card key={m.uri} style={{ padding: 10 }}>
          <Text style={styles.text}>{m.name}</Text>
          <Muted>
            {formatSize(m.size)}
            {m.uri === device.modelPath ? ` — ${t("backend.deviceSelected")}` : ""}
          </Muted>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {m.uri !== device.modelPath && (
              <Button title={t("backend.deviceSelect")} variant="secondary" onPress={() => set({ modelPath: m.uri })} />
            )}
            <Button
              title={t("backend.deviceDelete")}
              variant="ghost"
              onPress={() =>
                Alert.alert(t("backend.deviceDelete"), t("backend.deviceDeleteConfirm", { name: m.name }), [
                  { text: t("common.cancel"), style: "cancel" },
                  {
                    text: t("backend.deviceDelete"),
                    style: "destructive",
                    onPress: async () => {
                      if (m.uri === device.modelPath) {
                        await getDeviceBackend().unload();
                        set({ modelPath: "" });
                      }
                      await deleteModel(m.uri);
                      refresh();
                    },
                  },
                ])
              }
            />
          </View>
        </Card>
      ))}

      <Field
        label={t("backend.deviceDownloadUrl")}
        value={url}
        onChangeText={setUrl}
        keyboardType="url"
        placeholder="https://huggingface.co/…/resolve/main/model-Q4_K_M.gguf"
      />
      <Button
        title={progress !== null ? t("backend.deviceDownloading", { progress }) : t("backend.deviceDownload")}
        variant="secondary"
        onPress={download}
        disabled={progress !== null || !url.trim()}
      />
      <Button title={t("backend.deviceImport")} variant="secondary" onPress={doImport} loading={busy && progress === null} />

      <View style={{ height: 12 }} />
      <NumberField
        label={t("backend.contextLength")}
        value={device.contextLength}
        onChange={(contextLength) => set({ contextLength })}
      />
      <NumberField label={t("backend.maxTokens")} value={device.maxTokens} onChange={(maxTokens) => set({ maxTokens })} />
      <NumberField label={t("backend.deviceGpuLayers")} value={device.gpuLayers} onChange={(gpuLayers) => set({ gpuLayers })} />
      <NumberField label={t("backend.deviceThreads")} value={device.threads} onChange={(threads) => set({ threads })} />
      <NumberField
        label={t("backend.temperature")}
        float
        value={device.temperature}
        onChange={(temperature) => set({ temperature })}
      />
      <Toggle label={t("backend.deviceUseHtp")} value={device.useHtp} onChange={(useHtp) => set({ useHtp })} />
      <SamplerEditor value={device.samplers} onChange={(samplers) => set({ samplers })} unused={deviceUnused} />

      <Label>{t("moe.title")}</Label>
      <Muted>{t("moe.help")}</Muted>
      <View style={{ height: 6 }} />
      <NumberField
        label={t("moe.nCpuMoe")}
        value={device.nCpuMoe}
        onChange={(nCpuMoe) => set({ nCpuMoe: Math.max(0, Math.min(200, Math.round(nCpuMoe))) })}
        unused={deviceUnused.nCpuMoe}
      />
      <Toggle label={t("moe.useMmap")} value={device.useMmap} onChange={(useMmap) => set({ useMmap })} />

      <LoraEditor />
      <View style={{ height: 8 }} />

      <Text style={[styles.text, { marginBottom: 6 }]}>{loaded ? t("backend.deviceLoaded") : t("backend.deviceNotLoaded")}</Text>
      <Button
        title={t("backend.testConnection")}
        variant="secondary"
        onPress={loadNow}
        loading={busy}
        disabled={!device.modelPath || !info.available}
      />
      {loaded && (
        <Button
          title={t("backend.deviceUnload")}
          variant="ghost"
          onPress={async () => {
            await getDeviceBackend().unload();
            setLoaded(false);
          }}
        />
      )}
      {message && <Text style={{ color: message.ok ? colors.lime : colors.red, marginVertical: 6 }}>{message.text}</Text>}
    </View>
  );
}

export default function BackendSettings() {
  const { t } = useTranslation();
  const kind = useSettings((s) => s.activeBackend);
  const update = useSettings((s) => s.update);

  const help: Record<BackendKind, string> = {
    api: t("backend.kindApiHelp"),
    lan: t("backend.kindLanHelp"),
    device: t("backend.kindDeviceHelp"),
  };

  return (
    <View>
      <Segmented<BackendKind>
        value={kind}
        onChange={(activeBackend) => {
          update(() => ({ activeBackend }));
          activateBackend();
        }}
        options={[
          { value: "api", label: t("backend.kindApi") },
          { value: "lan", label: t("backend.kindLan") },
          { value: "device", label: t("backend.kindDevice") },
        ]}
      />
      <Muted>{help[kind]}</Muted>
      <View style={{ height: 12 }} />
      {kind === "api" && <HttpConfigEditor key="api" kind="api" />}
      {kind === "lan" && <HttpConfigEditor key="lan" kind="lan" />}
      {kind === "device" && <DeviceConfigEditor />}
    </View>
  );
}
