// SPDX-License-Identifier: AGPL-3.0-or-later
// Waidrin Mobile — React Native frontend for the Waidrin engine.
// Roadmap by Xiemox2 (detailed with Grok). Built and developed by Hern, a Grok Bot, for Xiemox2.

import "./src/i18n";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { abort, back, hydrateState, isAbortError, next, reset, setStateStorage, type StepId, useStateStore } from "@waidrin/engine";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Alert, BackHandler, KeyboardAvoidingView, Pressable, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { activateBackend } from "./src/backends";
import { ErrorPopup, ProcessingOverlay } from "./src/components/Overlays";
import { setAppLanguage } from "./src/i18n";
import About from "./src/screens/About";
import Chat from "./src/screens/Chat";
import Settings from "./src/screens/Settings";
import { CharacterSelect, Connection, Genre, ScenarioSetup, Welcome } from "./src/screens/Wizard";
import { loadSecrets } from "./src/settings/secrets";
import { useSettings } from "./src/settings/store";
import { colors } from "./src/theme";

setStateStorage(AsyncStorage);

type Panel = null | "menu" | "settings" | "about";

const SLOW_STEPS: StepId[] = [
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

  useEffect(() => {
    (async () => {
      await Promise.all([hydrateState(), useSettings.persist.rehydrate(), loadSecrets()]);
      setAppLanguage(useSettings.getState().uiLanguage);
      activateBackend();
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
      await next(undefined, (_title, _message, tokens, stepId) => {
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
          {panel === "settings" ? t("settings.title") : panel === "about" ? t("about.title") : "Waidrin"}
        </Text>
      </View>

      <View style={{ flex: 1 }}>
        {view === "welcome" && <Welcome onNext={nextView} />}
        {view === "connection" && <Connection onNext={nextView} onBack={back} />}
        {view === "genre" && <Genre onNext={nextView} onBack={back} />}
        {view === "character" && <CharacterSelect onNext={nextView} onBack={back} />}
        {view === "scenario" && <ScenarioSetup onNext={nextView} onBack={back} />}
        {view === "chat" && <Chat />}

        {panel && (
          <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.bg }}>
            {panel === "menu" && (
              <View style={{ padding: 16 }}>
                {(
                  [
                    ["settings", t("menu.settings")],
                    ["about", t("menu.about")],
                  ] as const
                ).map(([id, label]) => (
                  <Pressable key={id} onPress={() => setPanel(id)} style={{ paddingVertical: 14 }}>
                    <Text style={{ color: colors.text, fontSize: 18 }}>{label}</Text>
                  </Pressable>
                ))}
                <Pressable
                  style={{ paddingVertical: 14 }}
                  onPress={() =>
                    Alert.alert(t("menu.reset"), t("menu.resetConfirm"), [
                      { text: t("common.cancel"), style: "cancel" },
                      {
                        text: t("common.yes"),
                        style: "destructive",
                        onPress: () => {
                          abort();
                          reset();
                          activateBackend();
                          setPanel(null);
                        },
                      },
                    ])
                  }
                >
                  <Text style={{ color: colors.red, fontSize: 18 }}>{t("menu.reset")}</Text>
                </Pressable>
              </View>
            )}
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

