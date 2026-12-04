// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 Visual Novel settings: mode on/off, sprite packs (ZIP or folder), backgrounds per
// location and avatars per character of the current game.

import { useStateStore } from "@waidrin/engine";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Image, ScrollView, Text, View } from "react-native";
import { confirmDestructive, errorMessage } from "../components/confirm";
import { Button, Card, Field, Heading, Label, Muted, NumberField, Toggle, styles } from "../components/ui";
import { useGameExtras, useRuntime } from "../game/store";
import { imageUri } from "../images/service";
import { type AvatarSettings, useSettings, type VnSettings } from "../settings/store";
import { colors, spacing } from "../theme";
import { addGameVrm, removeGameVrm } from "../avatar/vrm/library";
import { addGameImage, deleteSpriteSet, importSpriteFolder, importSpriteZip, useSprites } from "../vn/library";

function Thumb({ uri }: { uri: string | null }) {
  if (!uri) return <View style={{ width: 40, height: 40, borderRadius: 6, backgroundColor: colors.panelAlt }} />;
  return <Image source={{ uri }} style={{ width: 40, height: 40, borderRadius: 6 }} resizeMode="cover" />;
}

export default function VisualNovel() {
  const { t } = useTranslation();
  const vn = useSettings((s) => s.vn);
  const update = useSettings((s) => s.update);
  const sets = useSprites((s) => s.sets);
  const images = useGameExtras((s) => s.images) ?? [];
  const saveId = useRuntime((s) => s.currentSaveId);
  const locations = useStateStore((s) => s.locations);
  const characters = useStateStore((s) => s.characters);
  const view = useStateStore((s) => s.view);
  const [packName, setPackName] = useState("");
  const [working, setWorking] = useState(false);
  const avatar = useSettings((s) => s.avatar);
  const setAvatar = (patch: Partial<AvatarSettings>) => update((s) => ({ ...s, avatar: { ...s.avatar, ...patch } }));
  const setVn = (patch: Partial<VnSettings>) => update((s) => ({ ...s, vn: { ...s.vn, ...patch } }));

  const run = async (fn: () => Promise<{ characters: string[]; images: number } | boolean | null>) => {
    setWorking(true);
    try {
      const r = await fn();
      if (r && typeof r === "object") Alert.alert(t("vn.title"), t("vn.imported", { images: r.images, characters: r.characters.join(", ") }));
    } catch (e) {
      Alert.alert(t("common.error"), errorMessage(e));
    } finally {
      setWorking(false);
    }
  };
  const imageOf = (kind: string, subject: string) => {
    const img = [...images].reverse().find((i) => i.kind === kind && i.subject === subject);
    return img && saveId ? imageUri(saveId, img.file) : null;
  };

  return (
    <ScrollView contentContainerStyle={{ padding: spacing(4), paddingBottom: spacing(12) }} keyboardShouldPersistTaps="handled">
      <Heading>{t("vn.title")}</Heading>
      <Card>
        <Muted>{t("vn.intro")}</Muted>
        <Toggle label={t("vn.enabled")} value={vn.enabled} onChange={(enabled) => setVn({ enabled })} />
        <NumberField label={t("vn.pageChars")} value={vn.pageChars} onChange={(n) => setVn({ pageChars: Math.max(80, Math.min(1200, n)) })} />
        <Toggle label={t("vn.avatarsInChat")} value={vn.avatarsInChat} onChange={(avatarsInChat) => setVn({ avatarsInChat })} />
        <Muted>{t("vn.emotionHint")}</Muted>
      </Card>
      <Card>
        <Heading>{t("avatar.title")}</Heading>
        <Muted>{t("avatar.intro")}</Muted>
        <Toggle label={t("avatar.modelControl")} value={avatar.modelControl} onChange={(modelControl) => setAvatar({ modelControl })} />
        <Muted>{t("avatar.modelControlHelp")}</Muted>
        <Toggle label={t("avatar.motion")} value={avatar.motion} onChange={(motion) => setAvatar({ motion })} />
        <Toggle label={t("vrm.use3d")} value={avatar.use3d !== false} onChange={(use3d) => setAvatar({ use3d })} />
        <Muted>{t("vrm.use3dHelp")}</Muted>
        <Muted>{t("avatar.format")}</Muted>
      </Card>

      <Card>
        <Label>{t("vn.sprites")}</Label>
        <Muted>{t("vn.spritesHint")}</Muted>
        <Field label={t("vn.packName")} value={packName} onChangeText={setPackName} placeholder={t("vn.packNamePlaceholder")} />
        <Button title={t("vn.importZip")} disabled={working} onPress={() => run(() => importSpriteZip(packName))} />
        <Button title={t("vn.importFolder")} variant="secondary" disabled={working} onPress={() => run(() => importSpriteFolder(packName))} />
        {Object.keys(sets).length === 0 ? <Muted>{t("vn.noSprites")}</Muted> : null}
        {Object.entries(sets).map(([key, set]) => (
          <View key={key} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 }}>
            <Thumb uri={set.files.neutral ?? Object.values(set.files)[0] ?? null} />
            <View style={{ flex: 1 }}>
              <Text style={styles.text}>{set.name}</Text>
              <Muted>{Object.keys(set.files).sort().join(", ")}</Muted>
            </View>
            <Text style={{ color: colors.red, padding: 6 }} onPress={() => confirmDestructive(t("vn.deleteSprites"), set.name, () => deleteSpriteSet(key))}>
              ✕
            </Text>
          </View>
        ))}
      </Card>

      <Card>
        <Label>{t("vn.backgrounds")}</Label>
        {view !== "chat" || !saveId ? <Muted>{t("vn.needGame")}</Muted> : <Muted>{t("vn.backgroundsHint")}</Muted>}
        {view === "chat" && saveId
          ? locations.map((l) => (
              <View key={l.name} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 }}>
                <Thumb uri={imageOf("background", l.name) ?? imageOf("scene", l.name)} />
                <Text style={[styles.text, { flex: 1 }]}>{l.name}</Text>
                <Button title={t("vn.pick")} variant="secondary" disabled={working} onPress={() => run(() => addGameImage("background", l.name))} />
              </View>
            ))
          : null}
      </Card>

      <Card>
        <Label>{t("vn.avatars")}</Label>
        {view === "chat" && saveId ? <Muted>{t("vn.avatarsHint")}</Muted> : <Muted>{t("vn.needGame")}</Muted>}
        {view === "chat" && saveId
          ? characters.map((c) => (
              <View key={c.name} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 }}>
                <Thumb uri={imageOf("avatar", c.name) ?? imageOf("character", c.name)} />
                <Text style={[styles.text, { flex: 1 }]}>{c.name}</Text>
                <Button title={t("vn.pick")} variant="secondary" disabled={working} onPress={() => run(() => addGameImage("avatar", c.name))} />
                <Button
                  title={imageOf("vrm", c.name) ? "3D ✓" : "3D"}
                  variant="ghost"
                  disabled={working}
                  onPress={() =>
                    imageOf("vrm", c.name)
                      ? confirmDestructive(t("vrm.remove"), c.name, () => run(async () => (await removeGameVrm(c.name), true)))
                      : run(() => addGameVrm(c.name))
                  }
                />
              </View>
            ))
          : null}
      </Card>
    </ScrollView>
  );
}
