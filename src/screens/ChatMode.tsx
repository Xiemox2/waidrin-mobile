// SPDX-License-Identifier: AGPL-3.0-or-later
// "Chat / Agent" mode, separate from the Waidrin game: free chat with a Character Card
// (or none) on the same backends, with optional tool calling. Chats are saved like games.

import { expandPluginCommand } from "../plugins/store";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Alert, FlatList, Image, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { RichText } from "../components/RichText";
import { confirmDestructive, errorMessage } from "../components/confirm";
import { Button, Card, Field, Heading, Label, Muted, Segmented, styles, Toggle } from "../components/ui";
import { bundledExamples, chatCommandTools, type ConfirmTool, chats, installExample, runChatToolCommand, sendChat } from "../chat/controller";
import { ToolChoicePicker } from "../components/ToolChoicePicker";
import { extractChatMemory, useChatMemory } from "../chat/memoryStore";
import { openPanel } from "../navigation";
import { cardGreeting, dropDanglingToolCalls } from "../chat/prompt";
import { useTools } from "../chat/toolStore";
import { defaultToolsOn } from "../chat/toolsGate";
import { ToolsToggle } from "../components/ToolsToggle";
import { groupMembers, isGroup } from "../chat/group";
import type { ChatMessage, ChatMeta, ChatSession, GroupTurnMode } from "../chat/types";
import { DictationButton } from "../voice/Dictation";
import { speak } from "../voice/service";
import { spriteFor, useAvatar, useSprites } from "../vn/library";
import { liveExpression } from "../avatar/expression";
import { Avatar2D } from "../avatar/AvatarStage";
import { useVrm } from "../avatar/vrm/library";
import { useAvatarLive } from "../avatar/useAvatarLive";
import { pickCharacterCard } from "../game/cardImport";
import { useGameExtras, useRuntime } from "../game/store";
import type { CharacterCard } from "../game/types";
import i18n from "../i18n";
import { useSettings } from "../settings/store";
import { colors, spacing } from "../theme";

const BACKEND_LABEL = { api: "backend.kindApi", lan: "backend.kindLan", device: "backend.kindDevice" } as const;

const msgId = () => `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

/** Asks the user before a network tool runs. */
const confirmTool: ConfirmTool = (tool, call) =>
  new Promise((resolve) => {
    let args = call.arguments;
    try {
      args = JSON.stringify(JSON.parse(call.arguments), null, 1);
    } catch {
      // show raw
    }
    Alert.alert(
      i18n.t("chatMode.confirmTitle"),
      i18n.t("chatMode.confirmBody", { name: tool.title || tool.name, args: args.slice(0, 600) }),
      [
        { text: i18n.t("chatMode.deny"), style: "cancel", onPress: () => resolve(false) },
        { text: i18n.t("chatMode.run"), onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });

// --- list / new chat ------------------------------------------------------------------

function NewChat({ onCreated }: { onCreated: (s: ChatSession) => void }) {
  const { t } = useTranslation();
  const gameCards = useGameExtras((s) => s.cards);
  // v0.4: several cards = group chat.
  const [picked, setPicked] = useState<CharacterCard[]>([]);
  const [extraCards, setExtraCards] = useState<CharacterCard[]>([]);
  const [turnMode, setTurnMode] = useState<GroupTurnMode>("roundRobin");
  const card = picked[0] ?? null;
  const toggleCard = (c: CharacterCard) =>
    setPicked((p) => (p.some((x) => x.id === c.id) ? p.filter((x) => x.id !== c.id) : [...p, c]));
  const [name, setName] = useState("");
  const [userName, setUserName] = useState("");
  const [agent, setAgent] = useState(() => defaultToolsOn(useSettings.getState().gameTools));
  const [advanced, setAdvanced] = useState(true);
  const [working, setWorking] = useState(false);

  const create = async () => {
    setWorking(true);
    try {
      const user = userName.trim() || t("chatMode.defaultUser");
      const session = chats.newSession({
        name: name.trim() || picked.map((c) => c.name).join(", ") || t("chatMode.defaultName", { date: new Date().toLocaleDateString(i18n.language) }),
        card,
        members: picked.length > 1 ? picked : undefined,
        turnMode: picked.length > 1 ? turnMode : undefined,
        userName: user,
        systemExtra: "",
        agent,
        advanced: agent && advanced,
        tasks: [],
      });
      const greeting = cardGreeting(card, user);
      if (greeting && card) {
        session.messages.push({ id: msgId(), role: "assistant", content: greeting, speakerId: card.id, speakerName: card.name, at: Date.now() });
      }
      onCreated(await chats.save(session));
      setName("");
      setPicked([]);
    } catch (e) {
      Alert.alert(t("common.error"), errorMessage(e));
    } finally {
      setWorking(false);
    }
  };

  const chip = (label: string, selected: boolean, onPress: () => void, key: string) => (
    <Pressable
      key={key}
      onPress={onPress}
      style={{
        paddingVertical: 6,
        paddingHorizontal: 10,
        borderRadius: 14,
        marginRight: 6,
        marginBottom: 6,
        backgroundColor: selected ? colors.gold : colors.panelAlt,
      }}
    >
      <Text style={{ color: selected ? colors.onAccent : colors.text }}>{label}</Text>
    </Pressable>
  );

  return (
    <Card>
      <Label>{t("chatMode.withCard")}</Label>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {chip(t("chatMode.noCard"), picked.length === 0, () => setPicked([]), "none")}
        {[...gameCards, ...extraCards].map((c) => chip(c.name, picked.some((x) => x.id === c.id), () => toggleCard(c), c.id))}
      </View>
      <Muted>{t("group.pickHint")}</Muted>
      {picked.length > 1 && (
        <>
          <Label>{t("group.turnMode")}</Label>
          <Segmented<GroupTurnMode>
            value={turnMode}
            onChange={setTurnMode}
            options={(["roundRobin", "all", "mention", "manual"] as const).map((v) => ({ value: v, label: t(`group.mode_${v}`) }))}
          />
          <Muted>{t(`group.modeHelp_${turnMode}`)}</Muted>
        </>
      )}
      <Button
        title={t("chatMode.importCard")}
        variant="ghost"
        onPress={async () => {
          try {
            const imported = await pickCharacterCard();
            if (imported) {
              setExtraCards((x) => [...x, imported]);
              setPicked((p) => [...p, imported]);
            }
          } catch (e) {
            Alert.alert(t("common.error"), errorMessage(e));
          }
        }}
      />
      <Field label={t("chatMode.name")} value={name} onChangeText={setName} autoCapitalize="sentences" placeholder={card?.name ?? ""} />
      <Field label={t("chatMode.userName")} value={userName} onChangeText={setUserName} autoCapitalize="words" />
      <ToolsToggle label={t("chatMode.agent")} value={agent} onApply={(on) => setAgent(on)} />
      <Muted>{t("toolsWarning.chatHint")}</Muted>
      {agent ? <Toggle label={t("agentPlus.toggle")} value={advanced} onChange={setAdvanced} /> : null}
      {agent ? <Muted>{t("agentPlus.hint")}</Muted> : null}
      <Button title={t("chatMode.newChat")} loading={working} onPress={create} />
    </Card>
  );
}

function ChatList({ onOpen }: { onOpen: (s: ChatSession) => void }) {
  const { t } = useTranslation();
  const [list, setList] = useState<ChatMeta[]>([]);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const refresh = useCallback(async () => setList(await chats.list()), []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  const open = async (id: string) => {
    try {
      onOpen(await chats.load(id));
    } catch (e) {
      Alert.alert(t("common.error"), errorMessage(e));
    }
  };
  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("chatMode.title")}</Heading>
      <Muted>{t("chatMode.hint", { backend: t(BACKEND_LABEL[useSettings.getState().activeBackend]) })}</Muted>
      <Button title={`🧠 ${t("chatMemory.open")}`} variant="secondary" onPress={() => openPanel("chatMemory")} />
      <NewChat onCreated={onOpen} />
      {list.length === 0 && <Muted>{t("chatMode.empty")}</Muted>}
      {list.map((m) => (
        <Card key={m.id}>
          {renaming?.id === m.id ? (
            <>
              <Field label={t("chatMode.rename")} value={renaming.name} onChangeText={(v) => setRenaming({ id: m.id, name: v })} autoFocus />
              <Button
                title={t("common.save")}
                onPress={async () => {
                  await chats.rename(m.id, renaming.name).catch((e) => Alert.alert(t("common.error"), errorMessage(e)));
                  setRenaming(null);
                  refresh();
                }}
              />
            </>
          ) : (
            <Pressable onPress={() => open(m.id)}>
              <Text style={[styles.text, { fontWeight: "700", color: colors.gold, fontSize: 17 }]}>{m.name}</Text>
              <Muted>
                {(m.cardName || t("chatMode.noCard")) + (m.agent ? " · 🔧" : "")} · {t("chatMode.messages", { count: m.messageCount })} ·{" "}
                {new Date(m.updatedAt).toLocaleString(i18n.language)}
              </Muted>
            </Pressable>
          )}
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button title={t("chatMode.open")} variant="secondary" onPress={() => open(m.id)} style={{ flex: 1 }} />
            <Button title={t("chatMode.rename")} variant="ghost" onPress={() => setRenaming({ id: m.id, name: m.name })} style={{ flex: 1 }} />
            <Button
              title={t("chatMode.delete")}
              variant="ghost"
              style={{ flex: 1 }}
              onPress={() =>
                confirmDestructive(t("chatMode.delete"), t("chatMode.deleteConfirm", { name: m.name }), async () => {
                  await chats.remove(m.id).catch((e) => Alert.alert(t("common.error"), errorMessage(e)));
                  refresh();
                })
              }
            />
          </View>
        </Card>
      ))}
    </ScrollView>
  );
}

// --- chat room ----------------------------------------------------------------------

function ToolBubble({ message, result }: { message: ChatMessage; result: Map<string, ChatMessage> }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ marginBottom: 8 }}>
      {message.content ? <RichText text={message.content} /> : null}
      {(message.toolCalls ?? []).map((c) => {
        const r = result.get(c.id);
        return (
          <Pressable
            key={c.id}
            onPress={() => setOpen(!open)}
            style={{ backgroundColor: colors.panelAlt, borderRadius: 8, padding: 8, marginTop: 4, borderLeftWidth: 3, borderLeftColor: r?.error ? colors.red : colors.lime }}
          >
            <Text style={{ color: colors.lime, fontSize: 14 }}>
              🔧 {c.name} {r ? (r.error ? "✕" : "✓") : "…"} {open ? "▾" : "▸"}
            </Text>
            {open && (
              <>
                <Text style={{ color: colors.muted, fontSize: 12, fontFamily: "monospace" }}>{c.arguments}</Text>
                {r && (
                  <>
                    <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>{t("chatMode.toolResult")}</Text>
                    <Text style={{ color: colors.text, fontSize: 12, fontFamily: "monospace" }}>{r.content.slice(0, 3000)}</Text>
                  </>
                )}
              </>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** v0.5: small round avatar of the character (card image, sprite or game image). */
function Avatar({ name, cardAvatar, raw }: { name: string | null; cardAvatar?: string; raw?: string }) {
  const show = useSettings((s) => s.vn.avatarsInChat);
  const modelControl = useSettings((s) => s.avatar.modelControl);
  const sets = useSprites((s) => s.sets);
  const found = useAvatar(name);
  // v0.5.1: the expression of this message (model tag, else the keyword classifier) when a sprite pack has it.
  const sprite = name && raw ? spriteFor(sets, name, liveExpression(raw, name, modelControl).expression) : null;
  const uri = sprite ?? cardAvatar ?? found;
  if (!show) return null;
  // v0.7.0: initials when there is no picture, so every AI bubble has an avatar.
  if (!uri)
    return (
      <View style={{ width: 34, height: 34, borderRadius: 17, marginRight: 8, backgroundColor: colors.panelAlt, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: colors.gold, fontWeight: "800" }}>{(name ?? "?").trim().slice(0, 1).toUpperCase()}</Text>
      </View>
    );
  return <Image source={{ uri }} style={{ width: 34, height: 34, borderRadius: 17, marginRight: 8, backgroundColor: colors.panelAlt }} />;
}

function MessageView({ message, results, userName, session }: { message: ChatMessage; results: Map<string, ChatMessage>; userName: string; session: ChatSession }) {
  if (message.role === "tool") return null;
  if (message.role === "user") {
    // v0.7.0: clean bubbles (user right, colors from the palette).
    return (
      <View style={{ alignSelf: "flex-end", maxWidth: "84%", marginBottom: 10, backgroundColor: colors.userBubble, borderRadius: 18, borderBottomRightRadius: 6, paddingVertical: 8, paddingHorizontal: 12 }}>
        <Text style={{ color: colors.muted, fontSize: 11, marginBottom: 2 }}>{userName}</Text>
        <Text style={{ color: colors.text, fontSize: 16 }}>{message.content}</Text>
      </View>
    );
  }
  const label = message.speakerName ? <Text style={{ color: colors.cyan, fontWeight: "700", fontSize: 13, marginBottom: 2 }}>{message.speakerName}</Text> : null;
  if (message.toolCalls?.length)
    return (
      <View>
        {label}
        <ToolBubble message={message} result={results} />
      </View>
    );
  const speaker = [session.card, ...(session.members ?? [])].find((c) => c && (c.id === message.speakerId || (!message.speakerId && c.id === session.card?.id))) ?? null;
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", marginBottom: 10, maxWidth: "94%" }}>
      {speaker ? <Avatar name={speaker.name} cardAvatar={speaker.avatar} raw={message.id === "streaming" ? undefined : message.content} /> : null}
      <View style={{ flexShrink: 1, backgroundColor: colors.aiBubble, borderRadius: 18, borderBottomLeftRadius: 6, paddingVertical: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border }}>
        {label ?? (speaker ? <Text style={{ color: colors.cyan, fontWeight: "700", fontSize: 13, marginBottom: 2 }}>{speaker.name}</Text> : null)}
        {message.error ? <Text style={{ color: colors.red }}>{message.content}</Text> : <RichText text={message.content} />}
        {!message.error && message.content && message.id !== "streaming" ? (
          <Pressable onPress={() => speak(message.content, i18n.language.startsWith("es") ? "es" : "en").catch(() => undefined)} hitSlop={8} style={{ alignSelf: "flex-end" }}>
            <Text style={{ color: colors.muted }}>🔊</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/**
 * v0.6.1 companion mode: full-screen live avatar (3D when the character has a .vrm) with
 * subtitles and the input, like a voice companion. Uses the chat's memory as usual.
 */
function Companion({
  speaker,
  raw,
  streaming,
  messageKey,
  running,
  onSend,
  onStop,
  onClose,
}: {
  speaker: CharacterCard;
  raw: string;
  streaming: boolean;
  messageKey: string;
  running: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const live = useAvatarLive({ raw, name: speaker.name, streaming, messageKey });
  const uri = live.uri ?? speaker.avatar ?? null;
  const vrm = useVrm(speaker.name, speaker.vrm);
  const [full, setFull] = useState(false);
  const [input, setInput] = useState("");
  const lang = i18n.language.startsWith("es") ? "es" : "en";
  const visible = liveExpression(raw, speaker.name, true).text.slice(-600);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: spacing(2), gap: 12 }}>
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={{ color: colors.gold, fontSize: 16 }}>‹ {t("companion.close")}</Text>
          </Pressable>
          <Text style={[styles.text, { flex: 1, fontWeight: "700" }]} numberOfLines={1}>
            {speaker.name}
          </Text>
          {vrm ? (
            <Pressable onPress={() => setFull(!full)} hitSlop={10}>
              <Text style={{ color: colors.gold }}>{full ? t("companion.bust") : t("companion.fullBody")}</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={() => speak(raw, lang).catch(() => undefined)} hitSlop={10}>
            <Text style={{ color: colors.gold, fontSize: 18 }}>🔊</Text>
          </Pressable>
        </View>
        <View style={{ flex: 1 }}>
          {uri || vrm ? (
            <Avatar2D vrmUri={vrm} fullBody={full} uri={uri} blinkUri={live.blinkUri} expression={live.expression} gesture={live.gesture} talking={live.talking} motion={live.motion} style={{ flex: 1 }} />
          ) : (
            <Muted>{t("companion.noAvatar")}</Muted>
          )}
        </View>
        {visible ? (
          <ScrollView style={{ maxHeight: 160, backgroundColor: colors.panel }} contentContainerStyle={{ padding: spacing(3) }}>
            <RichText text={visible} />
          </ScrollView>
        ) : null}
        <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end", padding: spacing(3), backgroundColor: colors.panel }}>
          <DictationButton lang={lang} onText={(x) => setInput((c) => (c ? `${c} ${x}` : x))} />
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder={t("chatMode.placeholder")}
            placeholderTextColor={colors.muted}
            multiline
            style={[styles.input, { flex: 1, maxHeight: 100 }]}
          />
          {running ? (
            <Button title={t("chat.stop")} variant="ghost" onPress={onStop} />
          ) : (
            <Button
              title={t("chat.send")}
              disabled={!input.trim()}
              onPress={() => {
                const text = input.trim();
                setInput("");
                onSend(text);
              }}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

/** v0.5.1: live avatar at the top of the chat (expression + gestures driven by the model). */
function LiveHeader({ speaker, raw, streaming, messageKey, open, onToggle }: { speaker: CharacterCard; raw: string; streaming: boolean; messageKey: string; open: boolean; onToggle: () => void }) {
  const show = useSettings((s) => s.vn.avatarsInChat);
  const live = useAvatarLive({ raw, name: speaker.name, streaming, messageKey });
  const uri = live.uri ?? speaker.avatar ?? null;
  const vrm = useVrm(speaker.name, speaker.vrm);
  if (!show || (!uri && !vrm)) return null;
  return (
    <Pressable onPress={onToggle} style={{ alignItems: "center", backgroundColor: colors.panel, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <Avatar2D vrmUri={vrm} uri={uri} blinkUri={live.blinkUri} expression={live.expression} gesture={live.gesture} talking={live.talking} motion={live.motion} style={{ width: "100%", height: open ? 170 : 56 }} />
    </Pressable>
  );
}

function ChatRoom({ initial, onBack }: { initial: ChatSession; onBack: () => void }) {
  const { t } = useTranslation();
  const [session, setSession] = useState(initial);
  const [live, setLive] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState("");
  const [streamSpeaker, setStreamSpeaker] = useState<string | undefined>(undefined);
  const [headerOpen, setHeaderOpen] = useState(true);
  const [input, setInput] = useState("");
  const [running, setRunning] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [companion, setCompanion] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const liveRef = useRef<ChatMessage[]>([]);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const gameBusy = useRuntime((s) => s.busy);
  const enabledCount = useTools((s) => s.tools.filter((x) => x.enabled).length);
  // Leaving the chat stops a reply in progress (what was produced is still saved), and
  // v0.6.1: remembers what is left of the chat (end-of-chat extraction).
  const latest = useRef(session);
  latest.current = session;
  useEffect(
    () => () => {
      controller.current?.abort();
      extractChatMemory(latest.current, true).catch(() => undefined);
    },
    [],
  );

  const persist = async (s: ChatSession) => {
    setSession(s);
    try {
      setSession(await chats.save(s));
    } catch (e) {
      Alert.alert(t("common.error"), errorMessage(e));
    }
  };

  const send = async (typed: string, speakers?: CharacterCard[]) => {
    const text = typed ? (expandPluginCommand(typed, "chat", session.userName) ?? typed) : typed;
    if (gameBusy || running) {
      Alert.alert(t("chatMode.title"), t("chatMode.busy"));
      return;
    }
    const user: ChatMessage = { id: msgId(), role: "user", content: text, at: Date.now() };
    const base = text ? { ...session, messages: [...session.messages, user] } : session;
    // v0.6.1: "/calc 2+2", "/wiki Mérida": run the tool directly, without the model.
    if (text.startsWith("/") && !speakers) {
      setRunning(true);
      try {
        const done = await runChatToolCommand(session, text, confirmTool);
        if (done) {
          await persist({ ...base, messages: [...base.messages, ...done] });
          return;
        }
      } finally {
        setRunning(false);
      }
    }
    // Group chat in "manual" mode: the user's message is saved; nobody answers until a character is tapped.
    if (!speakers && isGroup(base) && (base.turnMode ?? "roundRobin") === "manual") {
      await persist(base);
      return;
    }
    setSession(base);
    setRunning(true);
    const ac = new AbortController();
    controller.current = ac;
    let produced: ChatMessage[] = [];
    let latestTasks = base.tasks;
    try {
      produced = await sendChat(
        base,
        confirmTool,
        (p, s, speakerId) => {
          liveRef.current = [...p];
          setLive([...p]);
          setStreaming(s);
          setStreamSpeaker(speakerId);
        },
        ac.signal,
        speakers,
        (tasks) => {
          latestTasks = tasks;
          setSession((s) => ({ ...s, tasks }));
        },
      );
      const saved = { ...base, tasks: latestTasks, messages: [...base.messages, ...produced] };
      await persist(saved);
      // v0.6.1: long-term memory, every N messages (in the background).
      extractChatMemory(saved).catch(() => undefined);
      const voice = useSettings.getState().voice;
      const lastReply = [...produced].reverse().find((m) => m.role === "assistant" && !m.toolCalls?.length && m.content);
      if (voice.autoRead && voice.tts !== "off" && lastReply) {
        speak(produced.filter((m) => m.role === "assistant" && !m.toolCalls?.length).map((m) => (m.speakerName ? `${m.speakerName}. ${m.content}` : m.content)).join("\n\n"), i18n.language.startsWith("es") ? "es" : "en").catch(() => undefined);
      }
    } catch (e) {
      const aborted = ac.signal.aborted;
      const note: ChatMessage = {
        id: msgId(),
        role: "assistant",
        content: aborted ? t("chatMode.stopped") : `${t("common.error")}: ${errorMessage(e)}`,
        error: true,
        at: Date.now(),
      };
      // Keep what was produced before the error, but never a dangling tool call.
      const partial = liveRef.current.length ? liveRef.current : produced;
      const safe = dropDanglingToolCalls(partial);
      await persist({ ...base, tasks: latestTasks, messages: [...base.messages, ...safe, note] });
    } finally {
      liveRef.current = [];
      setLive([]);
      setStreaming("");
      setStreamSpeaker(undefined);
      setRunning(false);
      controller.current = null;
    }
  };

  const all = [...session.messages, ...live];
  const results = new Map(all.filter((m) => m.role === "tool" && m.toolCallId).map((m) => [m.toolCallId as string, m]));
  const streamingMsg: ChatMessage = { id: "streaming", role: "assistant", content: streaming, at: 0, speakerId: streamSpeaker, speakerName: streamSpeaker ? groupMembers(session).find((c) => c.id === streamSpeaker)?.name : undefined };
  const data = streaming ? [...all, streamingMsg] : all;
  // v0.5.1: the live avatar header shows whoever is speaking (streaming) or spoke last.
  const lastReply = [...all].reverse().find((m) => m.role === "assistant" && !m.toolCalls?.length && !m.error && m.content);
  const headSpeaker =
    groupMembers(session).find((c) => c.id === (streaming ? streamSpeaker ?? session.card?.id : lastReply?.speakerId ?? session.card?.id)) ?? session.card ?? null;

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", padding: spacing(2), gap: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Pressable onPress={onBack} disabled={running} hitSlop={10}>
          <Text style={{ color: colors.gold, fontSize: 16 }}>‹ {t("chatMode.back")}</Text>
        </Pressable>
        <Text style={[styles.text, { flex: 1, fontWeight: "700" }]} numberOfLines={1}>
          {session.name}
        </Text>
        {headSpeaker ? (
          <Pressable onPress={() => setCompanion(true)} hitSlop={10}>
            <Text style={{ color: colors.gold, fontSize: 14 }}>✦ {t("companion.open")}</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={() => setShowSettings(!showSettings)} hitSlop={10}>
          <Text style={{ color: colors.gold, fontSize: 18 }}>⚙</Text>
        </Pressable>
      </View>
      {companion && headSpeaker ? (
        <Companion
          speaker={headSpeaker}
          raw={streaming || lastReply?.content || ""}
          streaming={!!streaming}
          messageKey={streaming ? `stream:${session.messages.length}:${headSpeaker.id}` : (lastReply?.id ?? "none")}
          running={running}
          onSend={(text) => send(text)}
          onStop={() => controller.current?.abort()}
          onClose={() => setCompanion(false)}
        />
      ) : null}
      {headSpeaker ? (
        <LiveHeader
          speaker={headSpeaker}
          raw={streaming || lastReply?.content || ""}
          streaming={!!streaming}
          messageKey={streaming ? `stream:${session.messages.length}:${headSpeaker.id}` : (lastReply?.id ?? "none")}
          open={headerOpen}
          onToggle={() => setHeaderOpen(!headerOpen)}
        />
      ) : null}
      {showSettings && (
        <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ padding: spacing(3) }} keyboardShouldPersistTaps="handled">
          <ToolsToggle label={t("chatMode.agent")} value={session.agent} onApply={(on) => persist({ ...session, agent: on })} />
          {isGroup(session) && (
            <>
              <Label>{t("group.turnMode")}</Label>
              <Segmented<GroupTurnMode>
                value={session.turnMode ?? "roundRobin"}
                onChange={(turnMode) => persist({ ...session, turnMode })}
                options={(["roundRobin", "all", "mention", "manual"] as const).map((v) => ({ value: v, label: t(`group.mode_${v}`) }))}
              />
              <Muted>{t(`group.modeHelp_${session.turnMode ?? "roundRobin"}`)}</Muted>
            </>
          )}
          <Muted>{session.agent ? t("chatMode.agentHint", { count: enabledCount }) : t("chatMode.agentOff")}</Muted>
          <Toggle label={t("chatMemory.noMemory")} value={session.noMemory === true} onChange={(noMemory) => persist({ ...session, noMemory })} />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Button
              title={t("chatMemory.rememberNow")}
              variant="ghost"
              disabled={running || session.noMemory === true}
              onPress={async () => {
                const added = await extractChatMemory(session, true);
                const err = useChatMemory.getState().lastError;
                Alert.alert(t("chatMemory.title"), err ? `${t("common.error")}: ${err}` : t("chatMemory.added", { count: added }));
              }}
            />
            <Button title={t("chatMemory.open")} variant="ghost" onPress={() => openPanel("chatMemory")} />
          </View>
          {session.agent ? <ToolChoicePicker value={session.toolChoice} onChange={(toolChoice) => persist({ ...session, toolChoice })} tools={chatCommandTools(session)} /> : null}
          {session.agent ? <Toggle label={t("agentPlus.toggle")} value={session.advanced === true} onChange={(v) => persist({ ...session, advanced: v })} /> : null}
          {session.agent && session.advanced ? (
            <>
              <Label>{t("agentPlus.tasks")}</Label>
              {(session.tasks ?? []).length === 0 ? <Muted>{t("agentPlus.noTasks")}</Muted> : null}
              {(session.tasks ?? []).map((task) => (
                <Text key={task.id} style={[styles.text, { fontSize: 14, color: task.done ? colors.muted : colors.text }]}>
                  {task.done ? "☑" : "☐"} #{task.id} {task.text}
                  {task.note ? ` — ${task.note}` : ""}
                </Text>
              ))}
              {(session.tasks ?? []).length > 0 ? <Button title={t("agentPlus.clearTasks")} variant="ghost" onPress={() => persist({ ...session, tasks: [] })} /> : null}
            </>
          ) : null}
          <Field
            label={t("chatMode.userName")}
            defaultValue={session.userName}
            onEndEditing={(e) => e.nativeEvent.text.trim() && persist({ ...session, userName: e.nativeEvent.text.trim() })}
          />
          <Field
            label={t("chatMode.systemExtra")}
            help={t("chatMode.systemExtraHelp")}
            multiline
            defaultValue={session.systemExtra}
            onEndEditing={(e) => persist({ ...session, systemExtra: e.nativeEvent.text })}
          />
          <Button
            title={t("chatMode.clear")}
            variant="ghost"
            disabled={running}
            onPress={() =>
              confirmDestructive(t("chatMode.clear"), t("chatMode.clearConfirm"), () => {
                const greeting = cardGreeting(session.card, session.userName);
                persist({
                  ...session,
                  messages: greeting ? [{ id: msgId(), role: "assistant", content: greeting, at: Date.now() }] : [],
                });
              })
            }
          />
        </ScrollView>
      )}
      {session.agent && enabledCount === 0 ? (
        <View style={{ padding: spacing(2) }}>
          <Text style={{ color: colors.muted, fontSize: 13 }}>{t("chatMode.noTools")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Button title={t("toolChoice.openTools")} variant="secondary" onPress={() => openPanel("tools")} />
            <Button
              title={t("toolChoice.installExamples")}
              variant="ghost"
              onPress={() => {
                try {
                  const names = bundledExamples().flatMap((e) => installExample(e.file).map((m) => m.title || m.name));
                  Alert.alert(t("tools.title"), t("tools.installed", { names: names.join(", ") }));
                } catch (e) {
                  Alert.alert(t("common.error"), errorMessage(e));
                }
              }}
            />
          </View>
        </View>
      ) : null}
      <FlatList
        ref={listRef}
        data={data}
        keyExtractor={(m) => m.id}
        renderItem={({ item }) => <MessageView message={item} results={results} userName={session.userName} session={session} />}
        contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(6) }}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
        ListEmptyComponent={<Muted>{session.card ? t("chatMode.emptyCard", { name: session.card.name }) : t("chatMode.emptyChat")}</Muted>}
      />
      <View style={{ borderTopWidth: 1, borderTopColor: colors.border, padding: spacing(3), backgroundColor: colors.panel }}>
        {running ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <ActivityIndicator color={colors.gold} />
            <Text style={[styles.text, { flex: 1 }]}>{t("chatMode.thinking")}</Text>
            <Button title={t("chat.stop")} variant="ghost" onPress={() => controller.current?.abort()} />
          </View>
        ) : (
          <View>
          {isGroup(session) && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 6, alignItems: "center" }}>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{t("group.replyAs")}</Text>
              {groupMembers(session).map((m) => (
                <Pressable key={m.id} onPress={() => send(input.trim(), [m]).then(() => setInput(""))} style={{ backgroundColor: colors.panelAlt, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <Text style={{ color: colors.cyan }}>{m.name}</Text>
                </Pressable>
              ))}
            </View>
          )}
          <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
            <DictationButton lang={i18n.language.startsWith("es") ? "es" : "en"} onText={(x) => setInput((c) => (c ? `${c} ${x}` : x))} />
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder={t("chatMode.placeholder")}
              placeholderTextColor={colors.muted}
              multiline
              style={[styles.input, { flex: 1, maxHeight: 140 }]}
            />
            <Button
              title={t("chat.send")}
              disabled={!input.trim()}
              onPress={() => {
                const text = input.trim();
                setInput("");
                send(text);
              }}
            />
          </View>
          </View>
        )}
      </View>
    </View>
  );
}

export default function ChatMode() {
  const [open, setOpen] = useState<ChatSession | null>(null);
  return open ? <ChatRoom key={open.id} initial={open} onBack={() => setOpen(null)} /> : <ChatList onOpen={setOpen} />;
}
