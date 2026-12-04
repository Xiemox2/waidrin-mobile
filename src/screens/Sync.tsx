// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 LAN sync between two phones on the same Wi-Fi: one hosts (shows a pairing code),
// the other pairs, compares and syncs saves; conflicts are decided here.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView, Text, View } from "react-native";
import { errorMessage } from "../components/confirm";
import { Button, Card, Field, Heading, Label, Muted, NumberField, Segmented, styles } from "../components/ui";
import { useSettings } from "../settings/store";
import { type Comparison, compare, isPaired, mergeLibrary, pair, type Resolution, runSync } from "../sync/client";
import { startHost, stopHost, useSyncHost } from "../sync/server";
import { colors, spacing } from "../theme";

function HostPanel() {
  const { t } = useTranslation();
  const host = useSyncHost((s) => s);
  const sync = useSettings((s) => s.sync);
  const update = useSettings((s) => s.update);
  return (
    <Card>
      <Muted>{t("sync.hostHint")}</Muted>
      <NumberField label={t("sync.port")} value={sync.port} onChange={(port) => update((s) => ({ ...s, sync: { ...s.sync, port: Math.max(1024, Math.min(65535, port)) } }))} />
      {host.running ? (
        <>
          <Text style={[styles.text, { fontSize: 15 }]}>{t("sync.address")}</Text>
          <Text style={{ color: colors.gold, fontSize: 22, fontWeight: "700" }}>
            {host.address || "?"}:{host.port}
          </Text>
          <Text style={[styles.text, { fontSize: 15, marginTop: 8 }]}>{t("sync.code")}</Text>
          <Text style={{ color: colors.cyan, fontSize: 34, fontWeight: "700", letterSpacing: 6 }}>{host.code}</Text>
          <Muted>{t("sync.keepOpen")}</Muted>
          <Button title={t("sync.stop")} variant="secondary" onPress={stopHost} />
          {host.log.map((l) => (
            <Muted key={l}>{l}</Muted>
          ))}
        </>
      ) : (
        <Button title={t("sync.start")} onPress={() => startHost().catch((e) => Alert.alert(t("common.error"), errorMessage(e)))} />
      )}
      {host.error ? <Text style={{ color: colors.red }}>{host.error}</Text> : null}
    </Card>
  );
}

const ACTION_ICON = { push: "↑", pull: "↓", conflict: "⚠", skip: "=" } as const;

function ClientPanel() {
  const { t } = useTranslation();
  const sync = useSettings((s) => s.sync);
  const [host, setHost] = useState(sync.lastHost);
  const [code, setCode] = useState("");
  const [working, setWorking] = useState("");
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [resolutions, setResolutions] = useState<Record<string, Resolution>>({});
  const [result, setResult] = useState<string[]>([]);
  const paired = isPaired(host);

  const busy = async (label: string, fn: () => Promise<void>) => {
    setWorking(label);
    try {
      await fn();
    } catch (e) {
      Alert.alert(t("common.error"), errorMessage(e));
    } finally {
      setWorking("");
    }
  };

  return (
    <Card>
      <Muted>{t("sync.clientHint")}</Muted>
      <Field label={t("sync.hostAddress")} value={host} onChangeText={setHost} autoCapitalize="none" keyboardType="numbers-and-punctuation" placeholder="192.168.1.20:8765" />
      {!paired ? (
        <>
          <Field label={t("sync.code")} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} />
          <Button
            title={t("sync.pair")}
            disabled={!host.trim() || code.trim().length !== 6 || !!working}
            onPress={() =>
              busy(t("sync.pairing"), async () => {
                const device = await pair(host, code);
                setCode("");
                Alert.alert(t("sync.title"), t("sync.paired", { device }));
              })
            }
          />
        </>
      ) : (
        <>
          <Button
            title={t("sync.compare")}
            disabled={!!working}
            onPress={() =>
              busy(t("sync.comparing"), async () => {
                setResult([]);
                setResolutions({});
                setComparison(await compare(host));
              })
            }
          />
          <Button
            title={t("sync.mergeLibrary")}
            variant="ghost"
            disabled={!!working}
            onPress={() =>
              busy(t("sync.working"), async () => {
                const r = await mergeLibrary(host);
                Alert.alert(t("sync.title"), t("sync.merged", r));
              })
            }
          />
        </>
      )}
      {working ? <Text style={styles.text}>⏳ {working}</Text> : null}

      {comparison ? (
        <View style={{ marginTop: 10 }}>
          <Label>{t("sync.planTitle", { device: comparison.device })}</Label>
          {comparison.plan.length === 0 ? <Muted>{t("sync.nothing")}</Muted> : null}
          {comparison.plan.map((item) => (
            <View key={item.id} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 6 }}>
              <Text style={[styles.text, { color: item.action === "conflict" ? colors.red : colors.text }]}>
                {ACTION_ICON[item.action]} {item.name} · {t(`sync.action_${item.action}`)}
              </Text>
              {item.action === "conflict" ? (
                <Segmented<Resolution>
                  value={resolutions[item.id] ?? "skip"}
                  onChange={(r) => setResolutions((x) => ({ ...x, [item.id]: r }))}
                  options={[
                    { value: "skip", label: t("sync.skip") },
                    { value: "mine", label: t("sync.mine") },
                    { value: "theirs", label: t("sync.theirs") },
                    { value: "both", label: t("sync.both") },
                  ]}
                />
              ) : null}
            </View>
          ))}
          <Button
            title={t("sync.run")}
            disabled={!!working || comparison.plan.every((i) => i.action === "skip" || (i.action === "conflict" && (resolutions[i.id] ?? "skip") === "skip"))}
            onPress={() =>
              busy(t("sync.working"), async () => {
                const log = await runSync(comparison, resolutions, (name) => setWorking(`${t("sync.working")} ${name}`));
                setResult(log);
                setComparison(await compare(host));
                setResolutions({});
              })
            }
          />
          {result.map((l) => (
            <Muted key={l}>{l}</Muted>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

export default function Sync() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"client" | "host">(useSyncHost.getState().running ? "host" : "client");
  const sync = useSettings((s) => s.sync);
  const update = useSettings((s) => s.update);
  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("sync.title")}</Heading>
      <Muted>{t("sync.intro")}</Muted>
      <Field label={t("sync.deviceName")} defaultValue={sync.deviceName} onEndEditing={(e) => update((s) => ({ ...s, sync: { ...s.sync, deviceName: e.nativeEvent.text.trim() } }))} />
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: "client", label: t("sync.modeClient") },
          { value: "host", label: t("sync.modeHost") },
        ]}
      />
      {mode === "host" ? <HostPanel /> : <ClientPanel />}
      <Muted>{t("sync.limits")}</Muted>
    </ScrollView>
  );
}
