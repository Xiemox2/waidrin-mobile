// SPDX-License-Identifier: AGPL-3.0-or-later
// Debug panel: Waidrin's state machine (current state, running step, transitions)
// and what Phase 2 injected into the last prompt.

import { schemas, useStateStore } from "@waidrin/engine";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";
import { getDeviceBackend } from "../backends";
import { Button, Card, Heading, Label, Muted, styles } from "../components/ui";
import { updateDirectorNow } from "../game/runner";
import { useGameExtras, useRuntime } from "../game/store";
import { useSettings } from "../settings/store";
import { colors, spacing } from "../theme";

export default function Debug() {
  const { t } = useTranslation();
  const view = useStateStore((s) => s.view);
  const events = useStateStore((s) => s.events);
  const locations = useStateStore((s) => s.locations);
  const characters = useStateStore((s) => s.characters);
  const inputLength = useStateStore((s) => s.inputLength);
  const language = useStateStore((s) => s.language);
  const extras = useGameExtras((s) => s);
  const runtime = useRuntime((s) => s);
  const backendKind = useSettings((s) => s.activeBackend);
  const info = backendKind === "device" ? getDeviceBackend().modelInfo() : null;
  const inj = runtime.lastInjection;

  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }}>
      <Heading>{t("debug.title")}</Heading>
      <Card>
        <Label>{t("director.debugTitle")}</Label>
        <Muted>
          {extras.director?.plan
            ? t("director.debugMeta", { turn: extras.director.updatedTurn, reason: extras.director.reason || "?", tokens: Math.ceil(extras.director.plan.length / 3) })
            : t("director.none")}
        </Muted>
        {runtime.lastDirectorError ? <Text style={{ color: colors.red }}>{runtime.lastDirectorError}</Text> : null}
        {extras.director?.plan ? <Text style={[styles.text, { fontSize: 13, fontFamily: "monospace" }]}>{extras.director.plan}</Text> : null}
        <Button title={t("director.updateNow")} variant="secondary" disabled={runtime.busy || events.length === 0} onPress={() => updateDirectorNow().catch(() => undefined)} />
      </Card>
      <Card>
        <Label>{t("debug.machine")}</Label>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
          {schemas.View.options.map((v, i) => (
            <Text key={v} style={{ color: v === view ? colors.gold : colors.muted, fontWeight: v === view ? "700" : "400" }}>
              {i > 0 ? "→ " : ""}
              {v === view ? `[${v}]` : v}
            </Text>
          ))}
          <Text style={{ color: colors.muted }}>↺</Text>
        </View>
        <Text style={[styles.text, { marginTop: 8 }]}>
          {t("debug.view")}: <Text style={{ color: colors.gold }}>{view}</Text>
        </Text>
        <Text style={styles.text}>
          {t("debug.step")}:{" "}
          <Text style={{ color: runtime.busy ? colors.lime : colors.muted }}>
            {runtime.busy ? `${runtime.stepId ?? "…"} (${t(`steps.${runtime.stepId ?? "narrating"}`)})` : t("debug.idle")}
          </Text>
        </Text>
        <Muted>
          {t("debug.backend")}: {backendKind} · inputLength {inputLength} · language {language}
        </Muted>
      </Card>

      <Card>
        <Label>{t("debug.counts")}</Label>
        <Text style={styles.text}>
          {t("debug.save")}: {runtime.currentSaveName || "—"}
        </Text>
        <Text style={styles.text}>
          {t("debug.turn")}: {extras.turn} · {t("debug.events")}: {events.length} · {t("debug.locations")}: {locations.length} ·{" "}
          {t("debug.characters")}: {characters.length}
        </Text>
        <Muted>
          {events
            .slice(-12)
            .map((e) => e.type)
            .join(" · ")}
        </Muted>
      </Card>

      <Card>
        <Label>{t("debug.history")}</Label>
        {runtime.history.length === 0 ? <Muted>—</Muted> : null}
        {[...runtime.history].reverse().map((h) => (
          <Muted key={`${h.at}-${h.from}`}>
            {new Date(h.at).toLocaleTimeString()} · {h.from} → {h.to}
            {h.step ? ` (${h.step})` : ""}
          </Muted>
        ))}
      </Card>

      {backendKind === "device" && (
        <Card>
          <Label>{t("debug.model")}</Label>
          {info ? (
            <>
              <Text style={styles.text}>{info.description || info.architecture}</Text>
              <Muted>
                {info.architecture} · {(info.parameters / 1e9).toFixed(2)}B · {(info.sizeBytes / 1024 ** 3).toFixed(2)} GB ·{" "}
                {info.devices.join(", ") || "CPU"} · LoRA: {info.loras}
              </Muted>
              <Muted>{info.expertCount > 0 ? t("debug.moe", { count: info.expertCount, used: info.expertUsedCount }) : t("debug.dense")}</Muted>
            </>
          ) : (
            <Muted>{t("debug.notLoaded")}</Muted>
          )}
        </Card>
      )}

      <Card>
        <Label>{t("debug.lastPrompt")}</Label>
        {!inj ? (
          <Muted>{t("debug.noPrompt")}</Muted>
        ) : (
          <>
            <Muted>{new Date(inj.at).toLocaleTimeString()}</Muted>
            <Muted>
              {t("debug.budgets", {
                macro: inj.budgets.macro,
                recent: inj.budgets.recent,
                immediate: inj.budgets.immediate,
                lore: inj.budgets.lore,
                cap: inj.budgets.cap,
              })}
            </Muted>
            <Muted>
              {t("debug.used", {
                macro: inj.layerTokens.macro,
                recent: inj.layerTokens.recent,
                immediate: inj.layerTokens.immediate,
                lore: inj.loreTokens,
              })}
            </Muted>
            <Label>{t("debug.entries")}</Label>
            {inj.entries.length === 0 ? <Muted>—</Muted> : null}
            {inj.entries.map((e) => (
              <Muted key={e.id}>
                {e.title} · score {e.score} · hits {e.hits}
              </Muted>
            ))}
            <Label>{t("debug.rawText")}</Label>
            <Text selectable style={{ color: colors.text, fontSize: 12, fontFamily: "monospace" }}>
              {inj.text || "—"}
            </Text>
          </>
        )}
      </Card>
    </ScrollView>
  );
}
