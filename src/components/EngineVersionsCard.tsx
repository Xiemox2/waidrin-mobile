// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.7.0 Settings → Model / Engine → engine versions: download, verify (sha256 + Ed25519),
// activate (needs an app restart), keep the bundled and the last good engine, delete others.
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Linking, Text, View } from "react-native";
import {
  activateEngine,
  deleteEngine,
  engineLoadedThisSession,
  fetchEngineCatalog,
  type InstallProgress,
  installedBuilds,
  installEngine,
  readEngineState,
  restartForEngine,
} from "../engine/manager";
import { type EngineRelease, type EngineState, prunable, restartPending } from "../engine/state";
import { colors } from "../theme";
import { errorMessage } from "./confirm";
import { Button, Card, Heading, Label, Muted } from "./ui";

export function askRestart(t: (k: string) => string) {
  Alert.alert(t("engineVersions.restartTitle"), t("engineVersions.restartBody"), [
    { text: t("engineVersions.later"), style: "cancel" },
    {
      text: t("engineVersions.restartNow"),
      onPress: () => {
        if (!restartForEngine()) Alert.alert(t("engineVersions.restartTitle"), t("engineVersions.restartManual"));
      },
    },
  ]);
}

export function EngineVersionsCard() {
  const { t } = useTranslation();
  const [state, setState] = useState<EngineState | null>(null);
  const [installed, setInstalled] = useState<string[]>([]);
  const [catalog, setCatalog] = useState<EngineRelease[] | null>(null);
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState<InstallProgress | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setState(await readEngineState());
    setInstalled(await installedBuilds());
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const label = (b: string) => (b ? b : t("engineVersions.bundled"));
  const pending = state ? restartPending(state, engineLoadedThisSession()) : false;
  const names = Array.from(new Set([...(catalog ?? []).map((r) => r.build), ...installed]));

  const activate = async (build: string) => {
    await activateEngine(build);
    await refresh();
    askRestart(t);
  };

  return (
    <Card>
      <Heading>{t("engineVersions.title")}</Heading>
      <Muted>{t("engineVersions.intro")}</Muted>
      {state ? (
        <View style={{ marginVertical: 6, gap: 2 }}>
          <Text style={{ color: colors.text }}>{t("engineVersions.selected", { build: label(state.active) })}</Text>
          {state.loaded ? (
            <Text style={{ color: colors.muted }}>
              {t("engineVersions.lastLoaded", { build: state.loaded.build === "bundled" ? t("engineVersions.bundled") : state.loaded.build, variant: state.loaded.variant.replace(/^rnllama_jni_/, "") })}
            </Text>
          ) : null}
          {state.good ? <Text style={{ color: colors.muted }}>{t("engineVersions.lastGood", { build: state.good })}</Text> : null}
          {state.broken.length ? <Text style={{ color: colors.red }}>● {t("engineVersions.brokenList", { list: state.broken.join(", ") })}</Text> : null}
        </View>
      ) : null}
      {pending ? (
        <View style={{ borderWidth: 1, borderColor: colors.gold, borderRadius: 10, padding: 10, marginVertical: 6 }}>
          <Text style={{ color: colors.gold, fontWeight: "700" }}>{t("engineVersions.pending")}</Text>
          <Button title={t("engineVersions.restartNow")} onPress={() => askRestart(t)} />
        </View>
      ) : null}
      <Button
        title={t("engineVersions.search")}
        variant="secondary"
        loading={busy === "catalog"}
        onPress={async () => {
          setBusy("catalog");
          setError("");
          try {
            setCatalog(await fetchEngineCatalog());
          } catch (e) {
            setError(errorMessage(e));
          } finally {
            setBusy("");
          }
        }}
      />
      {catalog && catalog.length === 0 ? <Muted>{t("engineVersions.none")}</Muted> : null}
      {error ? <Text style={{ color: colors.red }}>{`${t("common.error")}: ${error}`}</Text> : null}
      {progress ? (
        <Muted>
          {progress.step === "manifest"
            ? t("engineVersions.verifyingManifest")
            : t("engineVersions.downloading", { file: progress.file ?? "", pct: progress.total ? Math.round((progress.done / progress.total) * 100) : 0 })}
        </Muted>
      ) : null}
      {names.map((build) => {
        const release = catalog?.find((r) => r.build === build);
        const isInstalled = installed.includes(build);
        const isActive = state?.active === build;
        const isBroken = state?.broken.includes(build);
        const canDelete = isInstalled && state ? prunable([build], state).length > 0 : false;
        return (
          <View key={build} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, marginTop: 8 }}>
            <Label>
              {build}
              {isActive ? ` · ${t("engineVersions.tagSelected")}` : ""}
              {state?.good === build ? ` · ${t("engineVersions.tagGood")}` : ""}
            </Label>
            {isBroken ? <Text style={{ color: colors.red }}>● {t("engineVersions.tagBroken")}</Text> : null}
            {release?.publishedAt ? <Muted>{release.publishedAt.slice(0, 10)}</Muted> : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {release && !isInstalled ? (
                <Button
                  title={t("engineVersions.download")}
                  style={{ flexGrow: 1 }}
                  loading={busy === build}
                  disabled={!!busy}
                  onPress={async () => {
                    setBusy(build);
                    setError("");
                    try {
                      await installEngine(release, setProgress);
                      await refresh();
                      Alert.alert(t("engineVersions.title"), t("engineVersions.installed", { build }), [
                        { text: t("engineVersions.later"), style: "cancel" },
                        { text: t("engineVersions.activate"), onPress: () => activate(build) },
                      ]);
                    } catch (e) {
                      setError(errorMessage(e));
                    } finally {
                      setBusy("");
                      setProgress(null);
                    }
                  }}
                />
              ) : null}
              {isInstalled && !isActive ? <Button title={isBroken ? t("engineVersions.retry") : t("engineVersions.activate")} style={{ flexGrow: 1 }} disabled={!!busy} onPress={() => activate(build)} /> : null}
              {canDelete ? (
                <Button
                  title={t("engineVersions.delete")}
                  variant="ghost"
                  style={{ flexGrow: 1 }}
                  disabled={!!busy}
                  onPress={async () => {
                    try {
                      await deleteEngine(build);
                    } catch (e) {
                      setError(errorMessage(e));
                    }
                    await refresh();
                  }}
                />
              ) : null}
              {release?.url ? <Button title={t("engineVersions.notes")} variant="ghost" style={{ flexGrow: 1 }} onPress={() => Linking.openURL(release.url)} /> : null}
            </View>
          </View>
        );
      })}
      {state?.active ? <Button title={t("engineVersions.useBundled")} variant="ghost" onPress={() => activate("")} /> : null}
      <Muted>{t("engineVersions.safety")}</Muted>
    </Card>
  );
}
