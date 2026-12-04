// SPDX-License-Identifier: AGPL-3.0-or-later
// Main story view, ported from Waidrin's Chat view and event components.

import { afterHostAction, hostMayAct, useMpHost } from "../multiplayer/host";
import { currentPlayer } from "../multiplayer/session";
import { expandPluginCommand } from "../plugins/store";
import { parseToolCommand, toolCommandNote } from "../chat/toolCommands";
import { gameToolsOn } from "../chat/toolsGate";
import { addCommandNote, gameCommandTools, runAnyTool } from "../game/gameTools";
import { abort, type Event, isAbortError, type StoredState, useStateStore } from "@waidrin/engine";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Alert, FlatList, Image, Pressable, Text, TextInput, View } from "react-native";
import { errorMessage } from "../components/confirm";
import { travelBackTo } from "../game/controller";
import { generateForCharacter, generateForScene, imageUri, useImageQueue } from "../images/service";
import { useSettings } from "../settings/store";
import { DictationButton } from "../voice/Dictation";
import { speak } from "../voice/service";
import { ErrorPopup } from "../components/Overlays";
import { RichText } from "../components/RichText";
import { Button, Card, Muted, styles } from "../components/ui";
import { runNext } from "../game/runner";
import { type AppStepId, useGameExtras, useRuntime } from "../game/store";
import { colors, spacing } from "../theme";
import VisualNovelView from "../vn/VisualNovelView";

function StoryImage({ kind, subject, onGenerate }: { kind: "scene" | "character"; subject: string; onGenerate: () => void }) {
  const { t } = useTranslation();
  const images = useGameExtras((s) => s.images);
  const saveId = useRuntime((s) => s.currentSaveId);
  const enabled = useSettings((s) => s.images.enabled);
  const queue = useImageQueue((s) => s.running);
  const stage = useImageQueue((s) => s.stage);
  const img = [...(images ?? [])].reverse().find((i) => i.kind === kind && i.subject === subject);
  if (img && saveId) {
    return (
      <Image
        source={{ uri: imageUri(saveId, img.file) }}
        style={{ width: "100%", aspectRatio: img.width && img.height ? img.width / img.height : 1, borderRadius: 8, marginTop: 8 }}
        resizeMode="cover"
      />
    );
  }
  if (!enabled) return null;
  return (
    <Pressable onPress={onGenerate} style={{ marginTop: 6 }}>
      <Text style={{ color: colors.gold, fontSize: 13 }}>{queue === subject ? `⏳ ${stage && stage !== "generating" ? t(`images.stage_${stage}`) : t("images.generating")}` : `🖼 ${t("images.generate")}`}</Text>
    </Pressable>
  );
}

function EventView({ event, index, state }: { event: Event; index: number; state: StoredState }) {
  const { t, i18n } = useTranslation();
  const busy = useRuntime((s) => s.busy);
  switch (event.type) {
    case "narration":
      return (
        <View style={{ paddingHorizontal: spacing(1) }}>
          {event.text ? <RichText text={event.text} /> : null}
          {event.text ? (
            <Pressable onPress={() => speak(event.text, state.language).catch((e) => Alert.alert(t("voice.ttsError"), errorMessage(e)))} hitSlop={8} style={{ alignSelf: "flex-end", marginTop: -6, marginBottom: 6 }}>
              <Text style={{ color: colors.muted, fontSize: 16 }}>🔊</Text>
            </Pressable>
          ) : null}
        </View>
      );
    case "action":
      return (
        <View style={{ alignSelf: "flex-end", maxWidth: "90%", marginBottom: 12, flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable
            disabled={busy}
            hitSlop={8}
            accessibilityLabel={t("branches.goBack")}
            onPress={() =>
              Alert.alert(t("branches.goBack"), t("branches.goBackConfirm", { action: event.action }), [
                { text: t("common.cancel"), style: "cancel" },
                {
                  text: t("branches.goBackOk"),
                  onPress: () => travelBackTo(index).catch((e) => Alert.alert(t("common.error"), errorMessage(e))),
                },
              ])
            }
          >
            <Text style={{ color: colors.muted, fontSize: 16 }}>⑂</Text>
          </Pressable>
          <Text style={{ color: colors.action, fontSize: 16, fontStyle: "italic", textAlign: "right", flexShrink: 1 }}>» {event.action}</Text>
        </View>
      );
    case "character_introduction": {
      const c = state.characters[event.characterIndex];
      if (!c) return null;
      return (
        <Card style={{ borderLeftWidth: 4, borderLeftColor: colors.cyan }}>
          <Muted>{t("chat.meet")}</Muted>
          <Text style={[styles.text, { fontWeight: "700", color: colors.cyan, fontSize: 18 }]}>{c.name}</Text>
          {/* v0.4: gender/race are engine placeholders and are not shown; the biography rules. */}
          <Text style={[styles.text, { marginTop: 6, fontSize: 15 }]}>{c.biography}</Text>
          <StoryImage kind="character" subject={c.name} onGenerate={() => generateForCharacter(c.name)} />
        </Card>
      );
    }
    case "location_change": {
      const l = state.locations[event.locationIndex];
      if (!l) return null;
      return (
        <View>
          {event.summary ? (
            <Card style={{ backgroundColor: colors.panelAlt }}>
              <Muted>{t("chat.summary")}</Muted>
              <Text style={[styles.text, { fontSize: 14 }]}>{event.summary}</Text>
            </Card>
          ) : null}
          <Card style={{ borderColor: colors.gold }}>
            <Text style={[styles.heading, { fontSize: 20, marginBottom: 4 }]}>{t("chat.entering", { name: l.name })}</Text>
            <Muted>{t(`chat.locationType.${l.type}`)}</Muted>
            <Text style={[styles.text, { marginTop: 6, fontSize: 15 }]}>{l.description}</Text>
            <StoryImage kind="scene" subject={l.name} onGenerate={() => generateForScene(event.locationIndex)} />
          </Card>
        </View>
      );
    }
    default:
      return null;
  }
}

export default function Chat() {
  const { t } = useTranslation();
  const state = useStateStore((s) => s);
  const { events, actions } = state;
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [tokens, setTokens] = useState(0);
  const [error, setError] = useState("");
  const [lastAction, setLastAction] = useState<string | undefined>(undefined);
  const [custom, setCustom] = useState("");
  const listRef = useRef<FlatList<Event>>(null);
  const vnMode = useSettings((s) => s.vn.enabled);

  const doAction = async (input?: string) => {
    // v0.6.1: "/wiki Mérida" runs an enabled tool directly; its result goes into the next narration.
    if (input?.startsWith("/") && expandPluginCommand(input, "game") === null) {
      const cmd = parseToolCommand(input, gameCommandTools(), useSettings.getState().uiLanguage);
      if (cmd) {
        if (!gameToolsOn(useGameExtras.getState().toolsEnabled)) {
          Alert.alert(t("toolChoice.label"), t("toolChoice.gameOff"));
          return;
        }
        setBusy(true);
        try {
          const r = await runAnyTool(cmd.tool, cmd.args, true);
          addCommandNote(toolCommandNote(cmd.tool, r.content, r.error));
          Alert.alert(`🔧 ${cmd.tool.title || cmd.tool.name}`, `${r.content.slice(0, 1500)}\n\n${t("toolChoice.gameNext")}`);
        } catch (e) {
          Alert.alert(t("common.error"), errorMessage(e));
        } finally {
          setBusy(false);
        }
        return;
      }
    }
    // v0.6: "/command args" of an enabled plugin expands to its template.
    const action = input ? (expandPluginCommand(input, "game") ?? input) : input;
    // v0.6 LAN multiplayer: the host acts only on its turn.
    if (!hostMayAct()) {
      Alert.alert(t("mp.title"), t("mp.notYourTurn", { name: currentPlayer(useMpHost.getState().state)?.name ?? "?" }));
      return;
    }
    setBusy(true);
    setLastAction(action);
    try {
      // runNext = Waidrin's next() + Phase 2 (scene summaries into memory, auto consolidation).
      await runNext(action, (_title, _message, tokenCount, stepId: AppStepId) => {
        setStep(t(`steps.${stepId}`));
        setTokens(tokenCount);
      });
      if (action) afterHostAction();
    } catch (e) {
      if (!isAbortError(e)) {
        setError((e instanceof Error ? e.message : String(e)) || t("common.unknownError"));
      }
    } finally {
      setBusy(false);
    }
    // Phase 3: read the new narration aloud.
    const voice = useSettings.getState().voice;
    if (voice.autoRead && voice.tts !== "off") {
      const last = [...useStateStore.getState().events].reverse().find((e) => e.type === "narration");
      if (last?.type === "narration" && last.text) speak(last.text, useStateStore.getState().language).catch(() => undefined);
    }
  };

  // Generate the opening narration and actions after entering the chat view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: run once
  useEffect(() => {
    if (actions.length === 0) {
      doAction();
      return () => abort();
    }
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when content grows
  useEffect(() => {
    const id = setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 50);
    return () => clearTimeout(id);
  }, [events]);

  return (
    <View style={{ flex: 1 }}>
      {vnMode ? (
        // v0.5 Visual Novel mode (Menu → Visual Novel).
        <VisualNovelView busy={busy} />
      ) : (
        <FlatList
          ref={listRef}
          data={events}
          keyExtractor={(_, i) => String(i)}
          renderItem={({ item, index }) => <EventView event={item} index={index} state={state} />}
          contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(6) }}
        />
      )}
      <View style={{ borderTopWidth: 1, borderTopColor: colors.border, padding: spacing(3), backgroundColor: colors.panel }}>
        {busy ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <ActivityIndicator color={colors.gold} />
            <Text style={[styles.text, { flex: 1 }]}>
              {t("chat.working", { step: step || t("common.loading") })} {tokens > 0 ? `(${t("chat.tokens", { count: tokens })})` : ""}
            </Text>
            <Button title={t("chat.stop")} variant="ghost" onPress={abort} />
          </View>
        ) : (
          <View>
            <Muted>{t("chat.yourAction")}</Muted>
            {actions.map((a) => (
              <Pressable
                key={a}
                onPress={() => doAction(a)}
                style={({ pressed }) => [
                  { padding: 10, borderRadius: 8, backgroundColor: colors.panelAlt, marginTop: 6, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Text style={{ color: colors.action, fontSize: 16 }}>{a}</Text>
              </Pressable>
            ))}
            <View style={{ flexDirection: "row", gap: 8, marginTop: 8, alignItems: "center" }}>
              <TextInput
                value={custom}
                onChangeText={setCustom}
                placeholder={t("chat.placeholder")}
                placeholderTextColor={colors.muted}
                style={[styles.input, { flex: 1 }]}
                onSubmitEditing={() => {
                  if (custom.trim()) {
                    const a = custom.trim();
                    setCustom("");
                    doAction(a);
                  }
                }}
                returnKeyType="send"
              />
              <DictationButton lang={state.language} onText={(text) => setCustom((c) => (c ? `${c} ${text}` : text))} />
              <Button
                title={t("chat.send")}
                disabled={!custom.trim()}
                onPress={() => {
                  const a = custom.trim();
                  setCustom("");
                  doAction(a);
                }}
              />
            </View>
            {actions.length === 0 && events.length > 0 && (
              <Button title={t("common.retry")} variant="secondary" onPress={() => doAction(lastAction)} />
            )}
          </View>
        )}
      </View>
      {error ? (
        <ErrorPopup
          message={error}
          onRetry={() => {
            setError("");
            doAction(lastAction);
          }}
          onCancel={() => setError("")}
        />
      ) : null}
    </View>
  );
}
