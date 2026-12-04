// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6 plugins / extensions: install (JSON file or the example), enable (with a warning),
// read panels, remove. Declarative only: no code runs. Format: docs/PLUGINS.md.

import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, ScrollView, Text } from "react-native";
import { confirmDestructive, errorMessage } from "../components/confirm";
import { RichText } from "../components/RichText";
import { askPluginWarning } from "../components/toolsWarning";
import { Button, Card, Heading, Label, Muted, Toggle, styles } from "../components/ui";
import { changeToolsSwitch } from "../chat/toolsGate";
import { EXAMPLE_PLUGIN } from "../plugins/example";
import { fillTemplate, parsePlugin, pluginActive } from "../plugins/manifest";
import { addPlugin, gameContext, removePlugin, setPluginEnabled, usePlugins } from "../plugins/store";
import { colors, spacing } from "../theme";

async function importPluginFile(): Promise<string | null> {
  const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: ["application/json", "text/plain", "*/*"] });
  if (r.canceled || !r.assets?.[0]) return null;
  const uri = r.assets[0].uri;
  try {
    const text = await FileSystem.readAsStringAsync(uri);
    if (text.length > 64_000) throw new Error("The plugin file is too big (max 64 KB)");
    const p = parsePlugin(text);
    addPlugin(p);
    return p.name;
  } finally {
    FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
  }
}

export default function Plugins() {
  const { t } = useTranslation();
  const plugins = usePlugins((s) => s.plugins);
  const [panel, setPanel] = useState<string | null>(null);
  const ctx = gameContext();
  const install = async (fn: () => Promise<string | null> | string | null) => {
    try {
      const name = await fn();
      if (name) Alert.alert(t("plugins.title"), t("plugins.installed", { name }));
    } catch (e) {
      Alert.alert(t("common.error"), errorMessage(e));
    }
  };
  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }}>
      <Heading>{t("plugins.title")}</Heading>
      <Muted>{t("plugins.intro")}</Muted>
      <Button title={t("plugins.import")} onPress={() => install(importPluginFile)} />
      <Button
        title={t("plugins.example")}
        variant="secondary"
        onPress={() =>
          install(() => {
            const p = parsePlugin(EXAMPLE_PLUGIN);
            addPlugin(p);
            return p.name;
          })
        }
      />
      {plugins.length === 0 ? <Muted>{t("plugins.none")}</Muted> : null}
      {plugins.map((p) => (
        <Card key={p.id}>
          <Text style={[styles.text, { fontWeight: "700", color: colors.gold }]}>
            {p.name} <Text style={{ color: colors.muted, fontWeight: "400" }}>v{p.version}{p.author ? ` · ${p.author}` : ""}</Text>
          </Text>
          {p.description ? <Muted>{p.description}</Muted> : null}
          <Muted>
            {t("plugins.adds", {
              hooks: [p.hooks.narration ? t("plugins.hookNarration") : "", p.hooks.chat ? t("plugins.hookChat") : ""].filter(Boolean).join(", ") || "—",
              commands: p.commands.map((c) => `/${c.name}`).join(" ") || "—",
              panels: p.panels.length,
            })}
          </Muted>
          <Toggle
            label={t("plugins.enabled")}
            value={pluginActive(p)}
            onChange={(next) => void changeToolsSwitch(next, () => askPluginWarning(p.name), (on, at) => setPluginEnabled(p.id, on, at))}
          />
          {pluginActive(p) &&
            p.panels.map((pa) => (
              <Pressable key={pa.id} onPress={() => setPanel(panel === `${p.id}/${pa.id}` ? null : `${p.id}/${pa.id}`)}>
                <Label>▸ {pa.title}</Label>
                {panel === `${p.id}/${pa.id}` ? <RichText text={fillTemplate(pa.content, ctx)} style={{ fontSize: 15 }} /> : null}
              </Pressable>
            ))}
          {pluginActive(p) && p.commands.length > 0 ? (
            <>
              <Label>{t("plugins.commands")}</Label>
              {p.commands.map((c) => (
                <Muted key={c.name}>
                  /{c.name} — {c.description || c.template.slice(0, 80)} ({t(`plugins.target_${c.target}`)})
                </Muted>
              ))}
            </>
          ) : null}
          <Button title={t("plugins.remove")} variant="ghost" onPress={() => confirmDestructive(t("plugins.remove"), t("plugins.removeConfirm", { name: p.name }), () => removePlugin(p.id))} />
        </Card>
      ))}
      <Muted>{t("plugins.format")}</Muted>
    </ScrollView>
  );
}
