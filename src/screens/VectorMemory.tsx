// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5: vector memory (RAG) settings and status, game-mode tools, World Info recursion.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView, Text, View } from "react-native";
import { deleteModel, downloadModel, formatSize, importModel, listModels, type ModelFile } from "../backends/device/models";
import { confirmDestructive, errorMessage } from "../components/confirm";
import { Button, Card, Field, Heading, Label, Muted, NumberField, Segmented, Toggle, styles } from "../components/ui";
import { gameToolsOn } from "../chat/toolsGate";
import { ToolsToggle } from "../components/ToolsToggle";
import { ToolChoicePicker } from "../components/ToolChoicePicker";
import { gameCommandTools } from "../game/gameTools";
import { updateExtras, useGameExtras, useRuntime } from "../game/store";
import { embeddingsLoaded, unloadEmbeddings } from "../rag/embedder";
import { reindexCurrentGame, searchMemory, useRag } from "../rag/service";
import { type RagSettings, SUGGESTED_EMBEDDING_MODELS } from "../rag/types";
import { type GameToolsSettings, type GameToolsSettingsChoice, useSettings } from "../settings/store";
import { colors, spacing } from "../theme";

export default function VectorMemory() {
  const { t } = useTranslation();
  const rag = useSettings((s) => s.rag);
  const tools = useSettings((s) => s.gameTools);
  const toolsEnabled = useGameExtras((s) => s.toolsEnabled);
  const memory = useSettings((s) => s.memory);
  const update = useSettings((s) => s.update);
  const status = useRag((s) => s);
  const saveId = useRuntime((s) => s.currentSaveId);
  const toolNotesError = useRuntime((s) => s.lastToolError);
  const [models, setModels] = useState<ModelFile[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState("");
  const [working, setWorking] = useState(false);

  const setRag = (patch: Partial<RagSettings>) => update((s) => ({ ...s, rag: { ...s.rag, ...patch } }));
  const setTools = (patch: Partial<GameToolsSettings & GameToolsSettingsChoice>) => update((s) => ({ ...s, gameTools: { ...s.gameTools, ...patch } }));
  const refresh = () => listModels("embeddings").then(setModels).catch(() => setModels([]));
  useEffect(() => {
    refresh();
  }, []);

  const download = async (url: string) => {
    setProgress(0);
    try {
      const path = await downloadModel(url, (f) => setProgress(Math.round(f * 100)), "embeddings").promise;
      setRag({ modelPath: path });
    } catch (e) {
      Alert.alert(t("common.error"), errorMessage(e));
    } finally {
      setProgress(null);
      refresh();
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("rag.title")}</Heading>
      <Card>
        <Muted>{t("rag.intro")}</Muted>
        <Toggle label={t("rag.enabled")} value={rag.enabled} onChange={(enabled) => setRag({ enabled })} />
        <Segmented
          options={[
            { value: "device", label: t("rag.device") },
            { value: "http", label: t("rag.http") },
          ]}
          value={rag.backend}
          onChange={(backend) => setRag({ backend })}
        />
      </Card>

      {rag.backend === "device" ? (
        <Card>
          <Label>{t("rag.model")}</Label>
          {models.length === 0 ? <Muted>{t("rag.noModels")}</Muted> : null}
          {models.map((m) => (
            <View key={m.uri} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginVertical: 3 }}>
              <Text
                style={[styles.text, { flex: 1, color: rag.modelPath === m.uri ? colors.gold : colors.text }]}
                onPress={() => setRag({ modelPath: m.uri })}
              >
                {rag.modelPath === m.uri ? "● " : "○ "}
                {m.name} · {formatSize(m.size)}
              </Text>
              <Text
                style={{ color: colors.red, padding: 4 }}
                onPress={() =>
                  confirmDestructive(t("rag.deleteModel"), m.name, async () => {
                    await unloadEmbeddings();
                    await deleteModel(m.uri);
                    if (rag.modelPath === m.uri) setRag({ modelPath: "" });
                    refresh();
                  })
                }
              >
                ✕
              </Text>
            </View>
          ))}
          {progress !== null ? <Text style={styles.text}>{t("rag.downloading", { pct: progress })}</Text> : null}
          {SUGGESTED_EMBEDDING_MODELS.map((m) => (
            <Button key={m.url} title={`⬇ ${m.name}`} variant="secondary" disabled={progress !== null} onPress={() => download(m.url)} />
          ))}
          <Button
            title={t("rag.import")}
            variant="ghost"
            onPress={async () => {
              try {
                const p = await importModel("embeddings");
                if (p) setRag({ modelPath: p });
              } catch (e) {
                Alert.alert(t("common.error"), errorMessage(e));
              }
              refresh();
            }}
          />
          <NumberField label={t("rag.contextLength")} value={rag.contextLength} onChange={(contextLength) => setRag({ contextLength: Math.max(128, contextLength) })} />
          <NumberField label={t("rag.gpuLayers")} value={rag.gpuLayers} onChange={(gpuLayers) => setRag({ gpuLayers: Math.max(0, gpuLayers) })} />
          <Toggle label={t("rag.unloadAfterUse")} value={rag.unloadAfterUse} onChange={(unloadAfterUse) => setRag({ unloadAfterUse })} />
          <Muted>{embeddingsLoaded() ? t("rag.loaded") : t("rag.notLoaded")}</Muted>
        </Card>
      ) : (
        <Card>
          <Field label={t("rag.httpUrl")} value={rag.httpUrl} onChangeText={(httpUrl) => setRag({ httpUrl })} autoCapitalize="none" />
          <Field label={t("rag.httpModel")} value={rag.httpModel} onChangeText={(httpModel) => setRag({ httpModel })} autoCapitalize="none" />
          <Label>{t("rag.httpKey")}</Label>
          <Segmented
            options={[
              { value: "none", label: t("rag.keyNone") },
              { value: "api", label: "API" },
              { value: "lan", label: "LAN" },
            ]}
            value={rag.httpKey}
            onChange={(httpKey) => setRag({ httpKey })}
          />
        </Card>
      )}

      <Card>
        <Label>{t("rag.prefixes")}</Label>
        <Segmented
          options={[
            { value: "auto", label: t("rag.prefixAuto") },
            { value: "none", label: t("rag.prefixNone") },
            { value: "custom", label: t("rag.prefixCustom") },
          ]}
          value={rag.prefixMode}
          onChange={(prefixMode) => setRag({ prefixMode })}
        />
        {rag.prefixMode === "custom" ? (
          <>
            <Field label={t("rag.queryPrefix")} value={rag.queryPrefix} onChangeText={(queryPrefix) => setRag({ queryPrefix })} autoCapitalize="none" />
            <Field label={t("rag.docPrefix")} value={rag.docPrefix} onChangeText={(docPrefix) => setRag({ docPrefix })} autoCapitalize="none" />
          </>
        ) : null}
        <NumberField label={t("rag.topK")} value={rag.topK} onChange={(topK) => setRag({ topK: Math.max(1, Math.min(20, topK)) })} />
        <NumberField label={t("rag.minScore")} float value={rag.minScore} onChange={(minScore) => setRag({ minScore: Math.max(-1, Math.min(1, minScore)) })} />
        <NumberField label={t("rag.budget")} value={rag.budget} onChange={(budget) => setRag({ budget: Math.max(50, budget) })} />
        <NumberField label={t("rag.skipRecent")} value={rag.skipRecentEvents} onChange={(skipRecentEvents) => setRag({ skipRecentEvents: Math.max(0, skipRecentEvents) })} />
        <Toggle label={t("rag.indexLore")} value={rag.indexLore} onChange={(indexLore) => setRag({ indexLore })} />
        <Toggle label={t("rag.indexMemory")} value={rag.indexMemory} onChange={(indexMemory) => setRag({ indexMemory })} />
      </Card>

      <Card>
        <Label>{t("rag.status")}</Label>
        <Muted>{saveId ? t("rag.chunks", { count: status.chunks }) : t("rag.noGame")}</Muted>
        {status.indexing ? <Text style={styles.text}>⏳ {t("rag.indexing")}</Text> : null}
        {status.lastError ? <Text style={{ color: colors.red }}>{t("rag.lastError", { error: status.lastError })}</Text> : null}
        {status.lastText ? (
          <>
            <Muted>{t("rag.lastRetrieval", { tokens: status.lastTokens })}</Muted>
            <Text style={[styles.text, { fontSize: 13 }]} numberOfLines={12}>
              {status.lastText}
            </Text>
          </>
        ) : null}
        <Button
          title={t("rag.reindex")}
          variant="secondary"
          disabled={!rag.enabled || !saveId || status.indexing}
          onPress={() => reindexCurrentGame().catch((e) => Alert.alert(t("common.error"), errorMessage(e)))}
        />
        <Field label={t("rag.testQuery")} value={query} onChangeText={setQuery} />
        <Button
          title={t("rag.test")}
          disabled={!rag.enabled || !query.trim() || working}
          onPress={async () => {
            setWorking(true);
            try {
              const r = await searchMemory(query.trim(), { skipRecent: false });
              setResult(r.text || t("rag.nothing"));
            } catch (e) {
              setResult(errorMessage(e));
            } finally {
              setWorking(false);
            }
          }}
        />
        {result ? <Text style={[styles.text, { fontSize: 13 }]}>{result}</Text> : null}
      </Card>

      <Heading>{t("gameTools.title")}</Heading>
      <Card>
        <Muted>{t("gameTools.intro")}</Muted>
        <Label>{t("toolsWarning.thisGame")}</Label>
        <ToolsToggle value={gameToolsOn(toolsEnabled)} onApply={(on) => updateExtras((e) => ({ ...e, toolsEnabled: on }))} />
        <Muted>{t("toolsWarning.thisGameHint")}</Muted>
        <Toggle label={t("gameTools.builtins")} value={tools.builtins} onChange={(builtins) => setTools({ builtins })} />
        <Toggle label={t("gameTools.installed")} value={tools.installed} onChange={(installed) => setTools({ installed })} />
        <ToolChoicePicker value={tools.toolChoice} onChange={(toolChoice) => setTools({ toolChoice })} tools={gameCommandTools()} />
        <NumberField label={t("gameTools.maxSteps")} value={tools.maxSteps} onChange={(maxSteps) => setTools({ maxSteps: Math.max(1, Math.min(5, maxSteps)) })} />
        {toolNotesError ? <Text style={{ color: colors.red }}>{t("gameTools.lastError", { error: toolNotesError })}</Text> : null}
      </Card>

      <Heading>{t("worldInfo.title")}</Heading>
      <Card>
        <Muted>{t("worldInfo.intro")}</Muted>
        <NumberField
          label={t("worldInfo.recursionDepth")}
          value={memory.recursionDepth ?? 2}
          onChange={(n) => update((s) => ({ ...s, memory: { ...s.memory, recursionDepth: Math.max(0, Math.min(5, n)) } }))}
        />
      </Card>
    </ScrollView>
  );
}
