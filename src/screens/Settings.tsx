// SPDX-License-Identifier: AGPL-3.0-or-later
import { useStateStore } from "@waidrin/engine";
import { useTranslation } from "react-i18next";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { activateBackend } from "../backends";
import { Button, Card, Heading, Label, Muted, NumberField, Segmented, Toggle } from "../components/ui";
import { memoryUnused } from "../settings/samplers";
import { effectiveBudgets } from "../game/memory";
import type { MemorySettings as MemorySettingsType } from "../game/types";
import { type LanguagePreference, setAppLanguage } from "../i18n";
import { defaultToolsOn } from "../chat/toolsGate";
import { AppearanceCard } from "../components/AppearanceCard";
import { BackupCard } from "../components/BackupCard";
import { EngineCard } from "../components/EngineCard";
import { EngineVersionsCard } from "../components/EngineVersionsCard";
import { PanelRow, RowGroup, SectionTitle, TopTabs } from "../components/Hub";
import { SETTINGS_CATEGORIES } from "../navigation";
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

function LanguageCard() {
  const { t } = useTranslation();
  const uiLanguage = useSettings((s) => s.uiLanguage);
  const storyLanguage = useSettings((s) => s.storyLanguage);
  const update = useSettings((s) => s.update);
  const options: { value: LanguagePreference; label: string }[] = [
    { value: "auto", label: t("settings.auto") },
    { value: "es", label: t("settings.spanish") },
    { value: "en", label: t("settings.english") },
  ];
  return (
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
  );
}

const page = { padding: spacing(4), paddingBottom: spacing(12) };

/** v0.7.0 Settings hub: categories with icons (Layla style). */
export default function Settings() {
  const { t } = useTranslation();
  return (
    <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
      <LanguageCard />
      <SectionTitle>{t("setcat.section")}</SectionTitle>
      <RowGroup>
        {SETTINGS_CATEGORIES.map((c, i) => (
          <PanelRow key={c.id} id={c.id} title={c.title} icon={c.icon} hint={c.hint} last={i === SETTINGS_CATEGORIES.length - 1} />
        ))}
      </RowGroup>
    </ScrollView>
  );
}

/** Model / engine: the AI backend (API, LAN, on-device) and the llama.cpp engine versions. */
export function SettingsModel() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"backend" | "engine">("backend");
  return (
    <View style={{ flex: 1 }}>
      <TopTabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "backend", label: t("setcat.tabBackend"), icon: "cloud-outline" },
          { value: "engine", label: t("setcat.tabEngine"), icon: "hardware-chip-outline" },
        ]}
      />
      <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
        {tab === "backend" ? (
          <Card>
            <Heading>{t("backend.title")}</Heading>
            <BackendSettings />
          </Card>
        ) : (
          <>
            <EngineCard />
            <EngineVersionsCard />
          </>
        )}
      </ScrollView>
    </View>
  );
}

export function SettingsMemory() {
  const { t } = useTranslation();
  return (
    <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
      <MemorySettings />
      <SectionTitle>{t("setcat.related")}</SectionTitle>
      <RowGroup>
        <PanelRow id="chatMemory" />
        <PanelRow id="memory" />
        <PanelRow id="lorebook" />
        <PanelRow id="vectors" last />
      </RowGroup>
    </ScrollView>
  );
}

export function SettingsTools() {
  const { t } = useTranslation();
  const gameTools = useSettings((s) => s.gameTools);
  const update = useSettings((s) => s.update);
  return (
    <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
      <Card>
        <Heading>{t("toolsWarning.settingsTitle")}</Heading>
        <Muted>{t("toolsWarning.settingsHint")}</Muted>
        <ToolsToggle
          label={t("toolsWarning.defaultToggle")}
          value={defaultToolsOn(gameTools)}
          onApply={(on, confirmedAt) => update((st) => ({ gameTools: { ...st.gameTools, enabled: on, confirmedAt: on ? confirmedAt : 0 } }))}
        />
      </Card>
      <SectionTitle>{t("setcat.related")}</SectionTitle>
      <RowGroup>
        <PanelRow id="tools" />
        <PanelRow id="plugins" last />
      </RowGroup>
    </ScrollView>
  );
}

export function SettingsAppearance() {
  const { t } = useTranslation();
  return (
    <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
      <AppearanceCard />
      <SectionTitle>{t("setcat.related")}</SectionTitle>
      <RowGroup>
        <PanelRow id="style" last />
      </RowGroup>
    </ScrollView>
  );
}

export function SettingsData() {
  const { t } = useTranslation();
  const update = useSettings((s) => s.update);
  const maxCheckpoints = useSettings((s) => s.maxCheckpoints);
  const exportDir = useSettings((s) => s.exportDirUri);
  return (
    <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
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
      <BackupCard />
      <SectionTitle>{t("setcat.related")}</SectionTitle>
      <RowGroup>
        <PanelRow id="saves" />
        <PanelRow id="sync" last />
      </RowGroup>
    </ScrollView>
  );
}
