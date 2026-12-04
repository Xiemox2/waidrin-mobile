// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6 local LAN multiplayer (basic): host a game, or join one as a player. Players pair with
// the host's code (same as LAN sync), then act in turns; the host's phone narrates.

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView, Text, TextInput, View } from "react-native";
import { errorMessage } from "../components/confirm";
import { Button, Card, Field, Heading, Label, Muted, Segmented, styles } from "../components/ui";
import { mpAction, mpJoin, mpLeave, mpState } from "../multiplayer/client";
import { closeMultiplayer, openMultiplayer, skipTurn, useMpHost } from "../multiplayer/host";
import { currentPlayer, type MpView } from "../multiplayer/session";
import { useSettings } from "../settings/store";
import { isPaired, pair } from "../sync/client";
import { deviceName, useSyncHost } from "../sync/server";
import { colors, spacing } from "../theme";

function HostPanel() {
  const { t } = useTranslation();
  const { state, lastError, log } = useMpHost();
  const sync = useSyncHost();
  const cur = currentPlayer(state);
  return (
    <Card>
      <Muted>{t("mp.hostIntro")}</Muted>
      {!state.open ? (
        <Button title={t("mp.open")} onPress={() => openMultiplayer().catch((e) => Alert.alert(t("common.error"), errorMessage(e)))} />
      ) : (
        <>
          <Text style={[styles.text, { color: colors.lime }]}>
            ● {sync.address || "?"}:{sync.port} · {t("mp.code")}: <Text style={{ fontWeight: "700", color: colors.gold }}>{sync.code}</Text>
          </Text>
          <Label>{t("mp.players")}</Label>
          {state.players.map((p) => (
            <Text key={p.id} style={[styles.text, { color: p.id === cur?.id ? colors.gold : colors.text }]}>
              {p.id === cur?.id ? "▶ " : "· "}
              {p.name}
              {p.id === "host" ? ` (${t("mp.you")})` : ""}
            </Text>
          ))}
          <Muted>{t("mp.round", { round: state.round })}{state.pending ? ` · ${t("mp.narrating")}` : ""}</Muted>
          {lastError ? <Text style={{ color: colors.red }}>{lastError}</Text> : null}
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button title={t("mp.skip")} variant="secondary" style={{ flex: 1 }} onPress={skipTurn} />
            <Button title={t("mp.close")} variant="ghost" style={{ flex: 1 }} onPress={closeMultiplayer} />
          </View>
          {log.slice(0, 8).map((l) => (
            <Muted key={l}>{l}</Muted>
          ))}
        </>
      )}
    </Card>
  );
}

function PlayerPanel() {
  const { t } = useTranslation();
  const lastHost = useSettings((s) => s.sync.lastHost);
  const [host, setHost] = useState(lastHost ?? "");
  const [code, setCode] = useState("");
  const [name, setName] = useState(deviceName());
  const [view, setView] = useState<MpView | null>(null);
  const [action, setAction] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const poll = (h: string) => {
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(() => {
      mpState(h)
        .then((v) => {
          setView(v);
          setError("");
        })
        .catch((e) => setError(errorMessage(e)));
    }, 2500);
  };
  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
  }, []);

  const join = async () => {
    try {
      if (!isPaired(host)) await pair(host, code);
      const v = await mpJoin(host, name);
      setView(v);
      poll(host);
    } catch (e) {
      Alert.alert(t("common.error"), errorMessage(e));
    }
  };

  if (!view) {
    return (
      <Card>
        <Muted>{t("mp.playerIntro")}</Muted>
        <Field label={t("sync.hostAddress")} value={host} onChangeText={setHost} keyboardType="url" autoCapitalize="none" />
        {!isPaired(host) ? <Field label={t("sync.code")} value={code} onChangeText={setCode} keyboardType="number-pad" /> : null}
        <Field label={t("mp.yourName")} value={name} onChangeText={setName} />
        <Button title={t("mp.join")} onPress={join} disabled={!host.trim()} />
      </Card>
    );
  }
  return (
    <Card>
      <Text style={[styles.text, { fontWeight: "700" }]}>
        {view.world} · {view.protagonist}
      </Text>
      <Muted>
        {view.players.map((p) => (p.current ? `▶ ${p.name}` : p.name)).join(" · ")} · {t("mp.round", { round: view.round })}
      </Muted>
      {error ? <Text style={{ color: colors.red }}>{error}</Text> : null}
      {view.story.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: display only
        <Text key={i} style={[styles.text, { marginVertical: 4, color: s.kind === "action" ? colors.action : colors.text, fontSize: s.kind === "action" ? 14 : 16 }]}>
          {s.kind === "action" ? `> ${s.text}` : s.text}
        </Text>
      ))}
      {view.yourTurn ? (
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center", marginTop: 8 }}>
          <TextInput value={action} onChangeText={setAction} placeholder={t("chat.placeholder")} placeholderTextColor={colors.muted} style={[styles.input, { flex: 1 }]} />
          <Button
            title="➤"
            loading={sending}
            disabled={!action.trim()}
            onPress={async () => {
              setSending(true);
              try {
                setView(await mpAction(host, action));
                setAction("");
              } catch (e) {
                Alert.alert(t("common.error"), errorMessage(e));
              } finally {
                setSending(false);
              }
            }}
          />
        </View>
      ) : (
        <Muted>{view.busy ? t("mp.narrating") : t("mp.waiting", { name: view.current })}</Muted>
      )}
      <Button
        title={t("mp.leave")}
        variant="ghost"
        onPress={() => {
          if (timer.current) clearInterval(timer.current);
          void mpLeave(host);
          setView(null);
        }}
      />
    </Card>
  );
}

export default function Multiplayer() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"host" | "player">("host");
  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("mp.title")}</Heading>
      <Muted>{t("mp.intro")}</Muted>
      <Segmented<"host" | "player">
        value={mode}
        onChange={setMode}
        options={[
          { value: "host", label: t("mp.host") },
          { value: "player", label: t("mp.player") },
        ]}
      />
      {mode === "host" ? <HostPanel /> : <PlayerPanel />}
    </ScrollView>
  );
}
