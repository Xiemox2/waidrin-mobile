// SPDX-License-Identifier: AGPL-3.0-or-later
import { useStateStore } from "@waidrin/engine";
import { useTranslation } from "react-i18next";
import { ScrollView } from "react-native";
import { activateBackend } from "../backends";
import { Button, Card, Heading, Label, Muted, NumberField, Segmented, Toggle } from "../components/ui";
import { memoryUnused } from "../settings/samplers";
import { effectiveBudgets } from "../game/memory";
import type { MemorySettings as MemorySettingsType } from "../game/types";
import { type LanguagePreference, setAppLanguage } from "../i18n";
import { defaultToolsOn } from "../chat/toolsGate";
import { AppearanceCard } from "../components/AppearanceCard";
import { EngineCard } from "../components/EngineCard";
import { ToolsToggle } from "../components/ToolsToggle";
import { useSettings } from "../settings/store";
import { spacing } from "../theme";
import BackendSettings from "./BackendSettings";

function MemorySettings() {
  const { t } = useTranslation();
  const memory = useSettings((s) => s.memory);
  const update = useSettings((s) => s.update);
  const inputLength = useStateStore((s) => s.inputLength);
  const unused = memoryUnused(memory);
  const set = (patch: Partial<MemorySettingsType>) => update((s) => ({ memory: { ...s.memory, ...patch } }));
  const int = (n: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(n)));
  const eff = effectiveBudgets(memory, inputLength);
  return (
    <Card>
      <Heading>{t("settingsMemory.title")}</Heading>
      <Toggle label={t("settingsMemory.memoryEnabled")} value={memory.memoryEnabled} onChange={(memoryEnabled) => set({ memoryEnabled })} />
      <NumberField label={t("settingsMemory.macroBudget")} unused={unused.macroBudget} value={memory.macroBudget} onChange={(n) => set({ macroBudget: int(n, 0, 100000) })} />
      <NumberField label={t("settingsMemory.recentBudget")} unused={unused.recentBudget} value={memory.recentBudget} onChange={(n) => set({ recentBudget: int(n, 0, 100000) })} />
      <NumberField
        label={t("settingsMemory.immediateBudget")} unused={unused.immediateBudget}
        value={memory.immediateBudget}
        onChange={(n) => set({ immediateBudget: int(n, 0, 100000) })}
      />
      <Toggle label={t("settingsMemory.loreEnabled")} value={memory.loreEnabled} onChange={(loreEnabled) => set({ loreEnabled })} />
      <NumberField label={t("settingsMemory.loreBudget")} unused={unused.loreBudget} value={memory.loreBudget} onChange={(n) => set({ loreBudget: int(n, 0, 100000) })} />
      <Toggle
        label={t("settingsMemory.autoConsolidate")}
        value={memory.autoConsolidate}
        onChange={(autoConsolidate) => set({ autoConsolidate })}
      />
      <NumberField
        label={t("settingsMemory.consolidateEvery")} unused={unused.consolidateEvery}
        value={memory.consolidateEvery}
        onChange={(n) => set({ consolidateEvery: int(n, 1, 1000) })}
      />
      <NumberField
        label={t("settingsMemory.maxShare")} unused={unused.maxShare}
        float
        value={memory.maxShare}
        onChange={(n) => set({ maxShare: Math.max(0.1, Math.min(0.8, n)) })}
      />
      <NumberField label={t("settingsMemory.scanDepth")} unused={unused.scanDepth} value={memory.scanDepth} onChange={(n) => set({ scanDepth: int(n, 1, 50) })} />
      <Muted>
        {t("settingsMemory.effective", { input: inputLength, macro: eff.macro, recent: eff.recent, immediate: eff.immediate, lore: eff.lore })}
      </Muted>
    </Card>
  );
}

export default function Settings() {
  const { t } = useTranslation();
  const uiLanguage = useSettings((s) => s.uiLanguage);
  const storyLanguage = useSettings((s) => s.storyLanguage);
  const update = useSettings((s) => s.update);
  const maxCheckpoints = useSettings((s) => s.maxCheckpoints);
  const exportDir = useSettings((s) => s.exportDirUri);
  const gameTools = useSettings((s) => s.gameTools);
  const options: { value: LanguagePreference; label: string }[] = [
    { value: "auto", label: t("settings.auto") },
    { value: "es", label: t("settings.spanish") },
    { value: "en", label: t("settings.english") },
  ];
  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("settings.title")}</Heading>
      <EngineCard />
      <Card>
        <Label>{t("settings.uiLanguage")}</Label>
        <Segmented
          value={uiLanguage}
          options={options}
          onChange={(v) => {
            update(() => ({ uiLanguage: v }));
            setAppLanguage(v);
          }}
        />
        <Label>{t("settings.storyLanguage")}</Label>
        <Segmented
          value={storyLanguage}
          options={options}
          onChange={(v) => {
            update(() => ({ storyLanguage: v }));
            activateBackend();
          }}
        />
      </Card>
      <Card>
        <Heading>{t("toolsWarning.settingsTitle")}</Heading>
        <Muted>{t("toolsWarning.settingsHint")}</Muted>
        <ToolsToggle
          label={t("toolsWarning.defaultToggle")}
          value={defaultToolsOn(gameTools)}
          onApply={(on, confirmedAt) => update((st) => ({ gameTools: { ...st.gameTools, enabled: on, confirmedAt: on ? confirmedAt : 0 } }))}
        />
      </Card>
      <AppearanceCard />
      <MemorySettings />
      <Card>
        <Heading>{t("settingsDetail.title")}</Heading>
        <NumberField
          label={t("settingsDetail.maxCheckpoints")}
          value={maxCheckpoints}
          onChange={(n) => update(() => ({ maxCheckpoints: Math.max(5, Math.min(500, Math.round(n))) }))}
        />
        <Muted>{t("settingsDetail.maxCheckpointsHelp")}</Muted>
        <Muted>{exportDir ? t("settingsDetail.exportDir", { dir: decodeURIComponent(exportDir).split(":").pop() }) : t("settingsDetail.exportDirNone")}</Muted>
        {exportDir ? <Button title={t("settingsDetail.exportDirReset")} variant="ghost" onPress={() => update(() => ({ exportDirUri: "" }))} /> : null}
        <Muted>{t("settingsDetail.legend")}</Muted>
      </Card>
      <Card>
        <Heading>{t("backend.title")}</Heading>
        <BackendSettings />
      </Card>
    </ScrollView>
  );
}
