// SPDX-License-Identifier: AGPL-3.0-or-later
// View and edit the 3 memory layers of the current game; manual consolidation.

import { abort, useStateStore } from "@waidrin/engine";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView, Text, View } from "react-native";
import { CommitField } from "../components/CommitField";
import { confirmDestructive, errorMessage } from "../components/confirm";
import { ProcessingOverlay } from "../components/Overlays";
import { Button, Card, Field, Heading, Label, Muted, NumberField, Toggle, styles } from "../components/ui";
import { effectiveBudgets, memoryTokenUsage, registerCategory } from "../game/memory";
import { compressMemoryNow, consolidateNow } from "../game/runner";
import type { DirectorSettings } from "../game/director";
import { updateExtras, useGameExtras, useRuntime } from "../game/store";
import { approxTokens } from "../game/text";
import { useSettings } from "../settings/store";
import { colors, spacing } from "../theme";

export default function Memory() {
  const { t } = useTranslation();
  const extras = useGameExtras((s) => s);
  const settings = useSettings((s) => s.memory);
  const inputLength = useStateStore((s) => s.inputLength);
  const events = useStateStore((s) => s.events);
  const locations = useStateStore((s) => s.locations);
  const busy = useRuntime((s) => s.busy);
  const lastError = useRuntime((s) => s.lastConsolidationError);
  const injection = useRuntime((s) => s.lastInjection);
  const [newCategory, setNewCategory] = useState("");
  const [progress, setProgress] = useState<number | null>(null);

  const budgets = effectiveBudgets(settings, inputLength);
  const usage = memoryTokenUsage(extras.memory);
  const remaining = Math.max(0, settings.consolidateEvery - (extras.turn - extras.lastConsolidationTurn));

  const setMemory = (patch: Partial<typeof extras.memory>) =>
    updateExtras((e) => ({ ...e, memory: { ...e.memory, ...patch } }));

  const director = useSettings((s) => s.director);
  const update = useSettings((s) => s.update);
  const setDirector = (patch: Partial<DirectorSettings>) => update((s) => ({ director: { ...s.director, ...patch } }));
  const compress = async () => {
    setProgress(0);
    try {
      const changed = await compressMemoryNow((_a, _b, count) => setProgress(count));
      Alert.alert(t("memory.compressTitle"), changed.length ? t("memory.compressed", { layers: changed.join(", ") }) : t("memory.compressedNothing"));
    } catch (e) {
      Alert.alert(t("common.error"), errorMessage(e));
    } finally {
      setProgress(null);
    }
  };

  const consolidate = async () => {
    setProgress(0);
    try {
      await consolidateNow((_a, _b, count) => setProgress(count));
      Alert.alert(t("memory.title"), t("memory.consolidated"));
    } catch (e) {
      Alert.alert(t("common.error"), errorMessage(e));
    } finally {
      setProgress(null);
    }
  };

  // Scene summaries written by Waidrin on every location change.
  const scenes: { place: string; summary: string }[] = [];
  let previous: number | null = null;
  for (const e of events) {
    if (e.type !== "location_change") continue;
    if (e.summary && previous !== null) scenes.push({ place: locations[previous]?.name ?? "?", summary: e.summary });
    previous = e.locationIndex;
  }

  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("memory.title")}</Heading>
      <Card>
        <Text style={styles.text}>{t("memory.turn", { turn: extras.turn })}</Text>
        <Muted>{settings.autoConsolidate ? t("memory.nextConsolidation", { count: remaining }) : t("memory.autoOff")}</Muted>
        {injection && (
          <Muted>
            {t("memory.injected", {
              memory: injection.layerTokens.macro + injection.layerTokens.recent + injection.layerTokens.immediate,
              lore: injection.loreTokens,
              cap: injection.budgets.cap,
            })}
          </Muted>
        )}
        {lastError ? <Text style={{ color: colors.red, marginTop: 6 }}>{t("memory.lastError", { error: lastError })}</Text> : null}
        <Button title={t("memory.consolidateNow")} onPress={consolidate} disabled={busy || events.length === 0} />
        <Muted>{t("memory.budgetsHint")}</Muted>
      </Card>

      <Card>
        <Text style={[styles.heading, { fontSize: 20 }]}>{t("memory.compressTitle")}</Text>
        <Muted>{t("memory.compressHint")}</Muted>
        <Toggle label={t("memory.smartCompress")} value={settings.smartCompress !== false} onChange={(smartCompress) => update((s) => ({ memory: { ...s.memory, smartCompress } }))} />
        <Button title={t("memory.compressNow")} variant="secondary" onPress={compress} disabled={busy || events.length === 0} />
      </Card>

      <Card>
        <Text style={[styles.heading, { fontSize: 20 }]}>{t("director.title")}</Text>
        <Muted>{t("director.intro")}</Muted>
        <Toggle label={t("director.enabled")} value={director.enabled} onChange={(enabled) => setDirector({ enabled })} />
        <NumberField label={t("director.every")} value={director.every} onChange={(n) => setDirector({ every: Math.max(1, Math.min(50, n)) })} />
        <NumberField label={t("director.budget")} value={director.budget} onChange={(n) => setDirector({ budget: Math.max(200, Math.min(3000, n)) })} />
        <Toggle label={t("director.turningPoints")} value={director.turningPoints} onChange={(turningPoints) => setDirector({ turningPoints })} />
        <Muted>{extras.director?.plan ? t("director.status", { turn: extras.director.updatedTurn, tokens: Math.ceil(extras.director.plan.length / 3) }) : t("director.none")}</Muted>
      </Card>

      <Card>
        <Text style={[styles.heading, { fontSize: 20 }]}>{t("memory.macro")}</Text>
        <Muted>{t("memory.tokens", { used: usage.macro, budget: budgets.macro })}</Muted>
        <View style={{ height: 8 }} />
        {extras.memory.macro.map((c, index) => (
          <View key={`${c.name}-${index}`}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Label>
                {c.name} · {t(`memory.origin_${c.origin}`)} · {approxTokens(c.content)}
              </Label>
              <View style={{ flex: 1 }} />
              <Text
                style={{ color: colors.red, padding: 4 }}
                onPress={() =>
                  confirmDestructive(t("memory.deleteCategory"), t("memory.deleteCategoryConfirm", { name: c.name }), () =>
                    setMemory({ macro: extras.memory.macro.filter((_, i) => i !== index) }),
                  )
                }
              >
                ✕
              </Text>
            </View>
            <CommitField
              value={c.content}
              multiline
              minHeight={60}
              onCommit={(content) =>
                setMemory({ macro: extras.memory.macro.map((m, i) => (i === index ? { ...m, content } : m)) })
              }
            />
          </View>
        ))}
        <Field label={t("memory.categoryName")} value={newCategory} onChangeText={setNewCategory} autoCapitalize="sentences" />
        <Button
          title={t("memory.addCategory")}
          variant="secondary"
          disabled={!newCategory.trim()}
          onPress={() => {
            setMemory({ macro: registerCategory(extras.memory.macro, newCategory, "user", extras.turn) });
            setNewCategory("");
          }}
        />
      </Card>

      <Card>
        <Text style={[styles.heading, { fontSize: 20 }]}>{t("memory.recent")}</Text>
        <Muted>{t("memory.tokens", { used: usage.recent, budget: budgets.recent })}</Muted>
        <View style={{ height: 8 }} />
        <CommitField value={extras.memory.recent} multiline minHeight={140} onCommit={(recent) => setMemory({ recent })} />
      </Card>

      <Card>
        <Text style={[styles.heading, { fontSize: 20 }]}>{t("memory.immediate")}</Text>
        <Muted>{t("memory.tokens", { used: usage.immediate, budget: budgets.immediate })}</Muted>
        <View style={{ height: 8 }} />
        <CommitField value={extras.memory.immediate} multiline onCommit={(immediate) => setMemory({ immediate })} />
      </Card>

      <Card>
        <Text style={[styles.heading, { fontSize: 20 }]}>{t("memory.scenes")}</Text>
        {scenes.length === 0 ? <Muted>{t("memory.noScenes")}</Muted> : null}
        {scenes.map((s, i) => (
          <View key={`scene-${i}`} style={{ marginBottom: 8 }}>
            <Label>
              {i + 1}. {s.place}
            </Label>
            <Text style={[styles.text, { fontSize: 14 }]}>{s.summary}</Text>
          </View>
        ))}
      </Card>

      <Card>
        <Text style={[styles.heading, { fontSize: 20 }]}>{t("memory.history")}</Text>
        {extras.consolidations.length === 0 ? <Muted>{t("memory.none")}</Muted> : null}
        {[...extras.consolidations].reverse().map((c) => (
          <Muted key={c.at}>
            {t("memory.historyItem", {
              turn: c.turn,
              lore: c.loreEntries,
              cats: c.newCategories.length ? c.newCategories.join(", ") : t("memory.none"),
            })}
          </Muted>
        ))}
      </Card>

      {progress !== null && <ProcessingOverlay title={t("steps.consolidatingMemory")} message={t("steps.slow")} tokenCount={progress} onCancel={abort} />}
    </ScrollView>
  );
}
