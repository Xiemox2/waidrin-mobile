// SPDX-License-Identifier: AGPL-3.0-or-later
// Agent tools: import (file / URL / bundled examples), enable/disable, inspect, delete.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { confirmDestructive, errorMessage } from "../components/confirm";
import { Button, Card, Field, Heading, Label, Muted, NumberField, Segmented, styles, Toggle } from "../components/ui";
import { bundledExamples, importToolsFromFile, importToolsFromUrl, installExample } from "../chat/controller";
import { type InstalledTool, removeTool, setToolEnabled, type ToolModeSetting, useTools } from "../chat/toolStore";
import { type ToolManifest, usesNetwork } from "../chat/tools";
import { colors, spacing } from "../theme";

function ToolItem({ item }: { item: InstalledTool }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const m = item.manifest;
  const impl = m.implementation;
  return (
    <Card>
      <Pressable onPress={() => setOpen(!open)}>
        <Text style={[styles.text, { fontWeight: "700", color: colors.gold }]}>
          {m.title || m.name} {open ? "▾" : "▸"}
        </Text>
        <Muted>
          {m.name} · {impl.type === "js" ? "JavaScript" : `HTTP ${impl.method}`}
          {usesNetwork(m) ? ` · 🌐 ${t("tools.network")}` : ""}
          {m.version ? ` · v${m.version}` : ""}
        </Muted>
      </Pressable>
      <Toggle label={t("tools.enabled")} value={item.enabled} onChange={(v) => setToolEnabled(item.id, v)} />
      {open && (
        <View>
          <Text style={styles.text}>{m.description}</Text>
          {m.author ? <Muted>{t("tools.author", { author: m.author })}</Muted> : null}
          <Muted>{t("tools.source", { source: item.source })}</Muted>
          <Label>{t("tools.parameters")}</Label>
          <Text style={{ color: colors.muted, fontFamily: "monospace", fontSize: 12 }}>{JSON.stringify(m.parameters, null, 1)}</Text>
          <Label>{impl.type === "js" ? t("tools.code") : t("tools.request")}</Label>
          <Text style={{ color: colors.text, fontFamily: "monospace", fontSize: 11 }}>
            {impl.type === "js"
              ? (Array.isArray(impl.code) ? impl.code.join("\n") : impl.code).slice(0, 4000)
              : `${impl.method} ${impl.url}${impl.body ? `\n\n${impl.body}` : ""}`}
          </Text>
          <Button
            title={t("tools.delete")}
            variant="ghost"
            onPress={() => confirmDestructive(t("tools.delete"), t("tools.deleteConfirm", { name: m.title || m.name }), () => removeTool(item.id))}
          />
        </View>
      )}
    </Card>
  );
}

export default function Tools() {
  const { t } = useTranslation();
  const tools = useTools((s) => s.tools);
  const confirmNetwork = useTools((s) => s.confirmNetwork);
  const toolMode = useTools((s) => s.toolMode);
  const maxSteps = useTools((s) => s.maxSteps);
  const [url, setUrl] = useState("");
  const [working, setWorking] = useState(false);

  const done = (manifests: ToolManifest[] | null) => {
    if (!manifests) return;
    const js = manifests.filter((m) => m.implementation.type === "js").length;
    Alert.alert(
      t("tools.title"),
      `${t("tools.installed", { names: manifests.map((m) => m.title || m.name).join(", ") })}${js ? `\n\n${t("tools.jsDisabled")}` : ""}`,
    );
  };
  const run = async (fn: () => Promise<ToolManifest[] | null>) => {
    setWorking(true);
    try {
      done(await fn());
    } catch (e) {
      Alert.alert(t("common.error"), errorMessage(e));
    } finally {
      setWorking(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("tools.title")}</Heading>
      <Muted>{t("tools.hint")}</Muted>
      <Card style={{ borderColor: colors.red }}>
        <Muted>{t("tools.jsWarning")}</Muted>
      </Card>

      <Card>
        <Toggle label={t("tools.confirmNetwork")} value={confirmNetwork} onChange={(v) => useTools.setState({ confirmNetwork: v })} />
        <Label>{t("tools.mode")}</Label>
        <Segmented<ToolModeSetting>
          value={toolMode}
          onChange={(v) => useTools.setState({ toolMode: v })}
          options={[
            { value: "auto", label: t("tools.modeAuto") },
            { value: "native", label: t("tools.modeNative") },
            { value: "json", label: t("tools.modeJson") },
          ]}
        />
        <Muted>{t("tools.modeHint")}</Muted>
        <NumberField
          label={t("tools.maxSteps")}
          value={maxSteps}
          onChange={(n) => useTools.setState({ maxSteps: Math.max(1, Math.min(20, n)) })}
        />
      </Card>

      <Card>
        <Button title={t("tools.importFile")} loading={working} onPress={() => run(importToolsFromFile)} />
        <Field label={t("tools.url")} value={url} onChangeText={setUrl} keyboardType="url" placeholder="https://…/tool.json" />
        <Button title={t("tools.importUrl")} variant="secondary" disabled={!url.trim() || working} onPress={() => run(() => importToolsFromUrl(url))} />
      </Card>

      <Card>
        <Label>{t("tools.examples")}</Label>
        <Muted>{t("tools.examplesHint")}</Muted>
        {bundledExamples().map((e) => (
          <Button key={e.file} title={`+ ${e.file}`} variant="ghost" onPress={() => run(async () => installExample(e.file))} />
        ))}
      </Card>

      <Label>{t("tools.list", { count: tools.length })}</Label>
      {tools.length === 0 && <Muted>{t("tools.empty")}</Muted>}
      {tools.map((item) => (
        <ToolItem key={item.id} item={item} />
      ))}
    </ScrollView>
  );
}
