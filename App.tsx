// SPDX-License-Identifier: AGPL-3.0-or-later
// Waidrin Mobile — React Native frontend for the Waidrin engine.
// Roadmap by Xiemox2 (detailed with Grok). Built and developed by Hern, a Grok Bot, for Xiemox2.

import ChatMemory from "./src/screens/ChatMemory";
import { isPanelId, PANELS, type PanelId, TABS, type TabId, useNav } from "./src/navigation";
import "./src/i18n";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { abort, back, getState, hydrateState, isAbortError, setStateStorage, useStateStore } from "@waidrin/engine";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, BackHandler, KeyboardAvoidingView, Pressable, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { activateBackend } from "./src/backends";
import { ErrorPopup, ProcessingOverlay, refreshOverlayStyles } from "./src/components/Overlays";
import { refreshStyles } from "./src/components/ui";
import { backupIfDue } from "./src/game/backupService";
import { initSaves } from "./src/game/controller";
import { defaultExtras } from "./src/game/memory";
import { installEngineHooks, runNext } from "./src/game/runner";
import { type AppStepId, useGameExtras, useRuntime } from "./src/game/store";
import { setAppLanguage } from "./src/i18n";
import About from "./src/screens/About";
import Branches from "./src/screens/Branches";
import ImageSettings from "./src/screens/ImageSettings";
import Style from "./src/screens/Style";
import VoiceSettings from "./src/screens/VoiceSettings";
import Cards from "./src/screens/Cards";
import Chat from "./src/screens/Chat";
import ChatMode from "./src/screens/ChatMode";
import Debug from "./src/screens/Debug";
import Lorebook from "./src/screens/Lorebook";
import Memory from "./src/screens/Memory";
import Saves from "./src/screens/Saves";
import Settings, { SettingsAppearance, SettingsData, SettingsMemory, SettingsModel, SettingsTools } from "./src/screens/Settings";
import More from "./src/screens/More";
import { Icon } from "./src/components/Hub";
import { TabBar } from "./src/components/TabBar";
import { clearRollbackNotice, readEngineState, runSmokeTestIfNeeded } from "./src/engine/manager";
import { setSmokePromise } from "./src/engine/session";
import Sync from "./src/screens/Sync";
import Plugins from "./src/screens/Plugins";
import Multiplayer from "./src/screens/Multiplayer";
import Tools from "./src/screens/Tools";
import VectorMemory from "./src/screens/VectorMemory";
import VisualNovel from "./src/screens/VisualNovel";
import { CharacterSelect, Connection, Genre, ScenarioSetup, Welcome } from "./src/screens/Wizard";
import { loadSecrets } from "./src/settings/secrets";
import { useSettings } from "./src/settings/store";
import { applyTheme, colors, isLightTheme } from "./src/theme";

setStateStorage(AsyncStorage);
installEngineHooks();

const SLOW_STEPS: AppStepId[] = [
  "consolidatingMemory",
  "directing",
  "compressingMemory",
  "researching",
  "generatingWorld",
  "generatingProtagonist",
  "generatingStartingLocation",
  "generatingCharacters",
  "generatingLocation",
  "summarizingScene",
];

function Main() {
  const { t } = useTranslation();
  const [ready, setReady] = useState(false);
  // v0.7.0: bottom tabs + panels opened from hubs (or by screens via openPanel()).
  const [tab, setTab] = useState<TabId>("story");
  const [panel, setPanelState] = useState<PanelId | null>(null);
  const setPanel = (id: PanelId | null) => {
    if (id === "chatMode" || id === "cards" || id === "settings") {
      setTab(id === "chatMode" ? "chats" : id === "cards" ? "characters" : "settings");
      setPanelState(null);
      return;
    }
    if (id) setTab(PANELS[id].tab);
    setPanelState(id);
  };
  const navSeq = useNav((s) => s.seq);
  // biome-ignore lint/correctness/useExhaustiveDependencies: react to new requests only
  useEffect(() => {
    const req = useNav.getState().request;
    if (isPanelId(req)) setPanel(req);
  }, [navSeq]);
  const [engineNotice, setEngineNotice] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<{ title: string; message: string; tokens: number } | null>(null);
  const [error, setError] = useState<{ message: string; retry?: () => void } | null>(null);
  const view = useStateStore((s) => s.view);
  const saveName = useRuntime((s) => s.currentSaveName);
  const saveId = useRuntime((s) => s.currentSaveId);
  // v0.6: theme. Applied before rendering; a new key re-mounts the screens with the new colors.
  const appearance = useSettings((s) => s.appearance);
  const themeKey = useMemo(() => {
    applyTheme(appearance);
    refreshStyles();
    refreshOverlayStyles();
    return `${appearance.theme}${appearance.accent}${appearance.textScale}${appearance.storyFont}${appearance.vnLayout}${JSON.stringify(appearance.custom)}`;
  }, [appearance]);

  useEffect(() => {
    (async () => {
      const hadExtras = (await AsyncStorage.getItem("waidrin-mobile-extras")) !== null;
      await Promise.all([hydrateState(), useSettings.persist.rehydrate(), loadSecrets(), useGameExtras.persist.rehydrate()]);
      setAppLanguage(useSettings.getState().uiLanguage);
      activateBackend();
      if (!hadExtras) useGameExtras.setState(defaultExtras(getState().language === "es" ? "es" : "en"), true);
      try {
        await initSaves();
      } catch (e) {
        console.warn("Could not initialise save slots", e);
      }
      setReady(true);
      // v0.7.0: check a newly selected llama.cpp engine (tiny model) and report automatic rollbacks.
      const smoke = runSmokeTestIfNeeded();
      setSmokePromise(smoke);
      smoke
        .then(async (r) => {
          const st = await readEngineState();
          if (r.ran && r.ok) setEngineNotice(t("engineVersions.smokeOk", { build: r.build }));
          else if (r.ran) setEngineNotice(t("engineVersions.rolledBack", { build: r.build, reason: r.reason ?? "" }));
          else if (st.rollback) setEngineNotice(t("engineVersions.rolledBack", { build: st.rollback.build, reason: st.rollback.reason }));
          if (st.rollback) clearRollbackNotice();
        })
        .catch(() => undefined);
      // v0.6: automatic backups (at start-up and after turns, when due).
      backupIfDue();
    })();
    const unsub = useGameExtras.subscribe((s, prev) => {
      if (s.turn !== prev.turn) backupIfDue();
    });
    return unsub;
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (panel) {
        setPanel(null);
        return true;
      }
      if (tab !== "story") {
        setTab("story");
        return true;
      }
      if (view !== "welcome" && view !== "chat") {
        back();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [panel, view, tab]);

  const nextView = async () => {
    activateBackend();
    try {
      await runNext(undefined, (_title, _message, tokens, stepId) => {
        const message =
          stepId === "checkingConnection"
            ? t("steps.checkingConnectionMsg")
            : SLOW_STEPS.includes(stepId)
              ? t("steps.slow")
              : t("steps.fast");
        setOverlay({ title: t(`steps.${stepId}`), message, tokens });
      });
    } catch (e) {
      if (!isAbortError(e)) {
        setError({ message: (e instanceof Error ? e.message : String(e)) || t("common.unknownError"), retry: nextView });
      }
    } finally {
      setOverlay(null);
    }
  };

  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={colors.gold} size="large" />
      </View>
    );
  }

  const title = panel ? t(PANELS[panel].title) : tab === "story" ? "Waidrin" : t(TABS.find((x) => x.id === tab)?.label ?? "");
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} key={themeKey}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 10, gap: 8 }}>
        {panel ? (
          <Pressable onPress={() => setPanel(null)} hitSlop={12} accessibilityLabel={t("common.back")}>
            <Icon name="chevron-back" size={26} color={colors.gold} />
          </Pressable>
        ) : null}
        <Text style={{ color: colors.text, fontSize: 20, fontWeight: "800" }} numberOfLines={1}>
          {title}
        </Text>
        {!panel && tab === "story" && saveName ? (
          <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 13, flex: 1 }}>
            · {saveName}
          </Text>
        ) : null}
      </View>
      {engineNotice ? (
        <Pressable onPress={() => setEngineNotice(null)} style={{ marginHorizontal: 12, marginBottom: 6, padding: 10, borderRadius: 12, backgroundColor: colors.panelAlt, borderWidth: 1, borderColor: colors.gold }}>
          <Text style={{ color: colors.text }}>{engineNotice}</Text>
          <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>{t("engineVersions.tapToClose")}</Text>
        </Pressable>
      ) : null}

      <View style={{ flex: 1 }}>
        {/* The story stays mounted under the other tabs so a running turn is not interrupted. */}
        <View style={{ flex: 1, display: tab === "story" && !panel ? "flex" : "none" }}>
          {view === "welcome" && <Welcome onNext={nextView} />}
          {view === "connection" && <Connection onNext={nextView} onBack={back} />}
          {view === "genre" && <Genre onNext={nextView} onBack={back} />}
          {view === "character" && <CharacterSelect onNext={nextView} onBack={back} />}
          {view === "scenario" && <ScenarioSetup onNext={nextView} onBack={back} />}
          {/* Keyed by save slot so loading another game remounts the story view. */}
          {view === "chat" && <Chat key={saveId ?? "chat"} />}
        </View>
        {!panel && tab === "chats" && <ChatMode />}
        {!panel && tab === "characters" && <Cards />}
        {!panel && tab === "more" && <More onError={(message) => setError({ message })} />}
        {!panel && tab === "settings" && <Settings />}

        {panel && (
          <View style={{ flex: 1 }}>
            {panel === "saves" && <Saves onOpened={() => { setPanel(null); setTab("story"); }} />}
            {panel === "branches" && <Branches onSwitched={() => { setPanel(null); setTab("story"); }} />}
            {panel === "style" && <Style />}
            {panel === "vectors" && <VectorMemory />}
            {panel === "vn" && <VisualNovel />}
            {panel === "sync" && <Sync />}
            {panel === "plugins" && <Plugins />}
            {panel === "multiplayer" && <Multiplayer />}
            {panel === "chatMemory" && <ChatMemory />}
            {panel === "images" && <ImageSettings />}
            {panel === "voice" && <VoiceSettings />}
            {panel === "tools" && <Tools />}
            {panel === "memory" && <Memory />}
            {panel === "lorebook" && <Lorebook />}
            {panel === "debug" && <Debug />}
            {panel === "about" && <About />}
            {panel === "set.model" && <SettingsModel />}
            {panel === "set.memory" && <SettingsMemory />}
            {panel === "set.tools" && <SettingsTools />}
            {panel === "set.appearance" && <SettingsAppearance />}
            {panel === "set.data" && <SettingsData />}
          </View>
        )}
      </View>
      <TabBar
        value={tab}
        onChange={(id) => {
          setPanelState(null);
          setTab(id);
        }}
      />

      {overlay && (
        <ProcessingOverlay title={overlay.title} message={overlay.message} tokenCount={overlay.tokens} onCancel={abort} />
      )}
      {error && (
        <ErrorPopup
          message={error.message}
          onRetry={
            error.retry
              ? () => {
                  const r = error.retry;
                  setError(null);
                  r?.();
                }
              : undefined
          }
          onCancel={() => setError(null)}
        />
      )}
    </View>
  );
}

function ThemedStatusBar() {
  const light = useSettings((s) => isLightTheme(s.appearance));
  return <StatusBar style={light ? "dark" : "light"} />;
}

export default function App() {
  return (
    <SafeAreaProvider>
      {/* Single KeyboardAvoidingView at the root (frame starts at y=0, so its maths are right with edge-to-edge). */}
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
        <SafeAreaView style={{ flex: 1 }}>
          <ThemedStatusBar />
          <Main />
        </SafeAreaView>
      </KeyboardAvoidingView>
    </SafeAreaProvider>
  );
}

