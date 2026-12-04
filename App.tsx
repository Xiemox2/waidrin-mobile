// SPDX-License-Identifier: AGPL-3.0-or-later
// Waidrin Mobile — React Native frontend for the Waidrin engine.
// Roadmap by Xiemox2 (detailed with Grok). Built and developed by Hern, a Grok Bot, for Xiemox2.

import "./src/i18n";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { abort, back, getState, hydrateState, isAbortError, setStateStorage, useStateStore } from "@waidrin/engine";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Alert, BackHandler, KeyboardAvoidingView, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { activateBackend } from "./src/backends";
import { ErrorPopup, ProcessingOverlay } from "./src/components/Overlays";
import { initSaves, newGame } from "./src/game/controller";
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
import Settings from "./src/screens/Settings";
import Sync from "./src/screens/Sync";
import Tools from "./src/screens/Tools";
import VectorMemory from "./src/screens/VectorMemory";
import VisualNovel from "./src/screens/VisualNovel";
import { CharacterSelect, Connection, Genre, ScenarioSetup, Welcome } from "./src/screens/Wizard";
import { loadSecrets } from "./src/settings/secrets";
import { useSettings } from "./src/settings/store";
import { colors } from "./src/theme";

setStateStorage(AsyncStorage);
installEngineHooks();

type Panel =
  | null
  | "menu"
  | "saves"
  | "branches"
  | "style"
  | "chatMode"
  | "tools"
  | "memory"
  | "lorebook"
  | "vectors"
  | "vn"
  | "sync"
  | "cards"
  | "images"
  | "voice"
  | "debug"
  | "settings"
  | "about";

const PANEL_TITLES: Record<Exclude<Panel, null | "menu">, string> = {
  saves: "saves.title",
  branches: "menu.branches",
  style: "menu.style",
  images: "menu.images",
  voice: "menu.voice",
  chatMode: "menu.chatMode",
  tools: "menu.tools",
  memory: "memory.title",
  lorebook: "lore.title",
  vectors: "menu.vectors",
  vn: "menu.vn",
  sync: "menu.sync",
  cards: "menu.cards",
  debug: "menu.debug",
  settings: "settings.title",
  about: "about.title",
};

const SLOW_STEPS: AppStepId[] = [
  "consolidatingMemory",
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
  const [panel, setPanel] = useState<Panel>(null);
  const [overlay, setOverlay] = useState<{ title: string; message: string; tokens: number } | null>(null);
  const [error, setError] = useState<{ message: string; retry?: () => void } | null>(null);
  const view = useStateStore((s) => s.view);
  const saveName = useRuntime((s) => s.currentSaveName);
  const saveId = useRuntime((s) => s.currentSaveId);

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
    })();
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (panel) {
        setPanel(null);
        return true;
      }
      if (view !== "welcome" && view !== "chat") {
        back();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [panel, view]);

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

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 8 }}>
        <Pressable onPress={() => setPanel(panel ? null : "menu")} hitSlop={12}>
          <Text style={{ color: colors.gold, fontSize: 26 }}>{panel ? "✕" : "☰"}</Text>
        </Pressable>
        <Text style={{ color: colors.gold, fontSize: 18, fontWeight: "700", marginLeft: 12 }}>
          {panel && panel !== "menu" ? t(PANEL_TITLES[panel]) : "Waidrin"}
        </Text>
        {!panel && saveName ? (
          <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 13, marginLeft: 10, flex: 1 }}>
            · {saveName}
          </Text>
        ) : null}
      </View>

      <View style={{ flex: 1 }}>
        {view === "welcome" && <Welcome onNext={nextView} />}
        {view === "connection" && <Connection onNext={nextView} onBack={back} />}
        {view === "genre" && <Genre onNext={nextView} onBack={back} />}
        {view === "character" && <CharacterSelect onNext={nextView} onBack={back} />}
        {view === "scenario" && <ScenarioSetup onNext={nextView} onBack={back} />}
        {/* Keyed by save slot so loading another game remounts the story view. */}
        {view === "chat" && <Chat key={saveId ?? "chat"} />}

        {panel && (
          <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.bg }}>
            {panel === "menu" && (
              <ScrollView contentContainerStyle={{ padding: 16 }}>
                {(
                  [
                    ["saves", t("menu.saves")],
                    ["branches", t("menu.branches")],
                    ["style", t("menu.style")],
                    ["chatMode", t("menu.chatMode")],
                    ["tools", t("menu.tools")],
                    ["memory", t("menu.memory")],
                    ["lorebook", t("menu.lorebook")],
                    ["vectors", t("menu.vectors")],
                    ["cards", t("menu.cards")],
                    ["vn", t("menu.vn")],
                    ["sync", t("menu.sync")],
                    ["images", t("menu.images")],
                    ["voice", t("menu.voice")],
                    ["debug", t("menu.debug")],
                    ["settings", t("menu.settings")],
                    ["about", t("menu.about")],
                  ] as const
                ).map(([id, label]) => (
                  <Pressable key={id} onPress={() => setPanel(id)} style={{ paddingVertical: 12 }}>
                    <Text style={{ color: colors.text, fontSize: 18 }}>{label}</Text>
                  </Pressable>
                ))}
                <Pressable
                  style={{ paddingVertical: 12 }}
                  onPress={() => {
                    if (useRuntime.getState().busy) {
                      Alert.alert(t("menu.reset"), t("saves.busy"));
                      return;
                    }
                    Alert.alert(t("menu.reset"), t("menu.resetConfirm"), [
                      { text: t("common.cancel"), style: "cancel" },
                      {
                        text: t("common.yes"),
                        onPress: async () => {
                          try {
                            await newGame();
                          } catch (e) {
                            setError({ message: e instanceof Error ? e.message : String(e) });
                          }
                          setPanel(null);
                        },
                      },
                    ]);
                  }}
                >
                  <Text style={{ color: colors.gold, fontSize: 18 }}>{t("menu.reset")}</Text>
                </Pressable>
              </ScrollView>
            )}
            {panel === "saves" && <Saves onOpened={() => setPanel(null)} />}
            {panel === "branches" && <Branches onSwitched={() => setPanel(null)} />}
            {panel === "style" && <Style />}
            {panel === "vectors" && <VectorMemory />}
            {panel === "vn" && <VisualNovel />}
            {panel === "sync" && <Sync />}
            {panel === "images" && <ImageSettings />}
            {panel === "voice" && <VoiceSettings />}
            {panel === "chatMode" && <ChatMode />}
            {panel === "tools" && <Tools />}
            {panel === "memory" && <Memory />}
            {panel === "lorebook" && <Lorebook />}
            {panel === "cards" && <Cards />}
            {panel === "debug" && <Debug />}
            {panel === "settings" && <Settings />}
            {panel === "about" && <About />}
          </View>
        )}
      </View>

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

export default function App() {
  return (
    <SafeAreaProvider>
      {/* Single KeyboardAvoidingView at the root (frame starts at y=0, so its maths are right with edge-to-edge). */}
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
        <SafeAreaView style={{ flex: 1 }}>
          <StatusBar style="light" />
          <Main />
        </SafeAreaView>
      </KeyboardAvoidingView>
    </SafeAreaProvider>
  );
}

