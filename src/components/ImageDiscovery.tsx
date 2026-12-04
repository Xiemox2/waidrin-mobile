// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6: "Search the network" for a Local Dream / Nightmare server on another device.

import { getIpAddressAsync } from "expo-network";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text } from "react-native";
import { type DiscoverableBackend, discoverImageServers, type FoundServer } from "../images/discovery";
import { colors } from "../theme";
import { Button, Muted } from "./ui";

export function ImageDiscovery({ backend, onPick, remote }: { backend: DiscoverableBackend; onPick: (url: string) => void; remote: boolean }) {
  const { t } = useTranslation();
  const [progress, setProgress] = useState<string | null>(null);
  const [found, setFound] = useState<FoundServer[] | null>(null);
  const scan = async () => {
    setFound(null);
    setProgress("…");
    try {
      const ip = await getIpAddressAsync().catch(() => "");
      const list = await discoverImageServers({
        ip,
        backends: [backend],
        fetch: (url, init) => fetch(url, init),
        onProgress: (d, n) => d % 20 === 0 && setProgress(`${d}/${n}`),
      });
      setFound(list);
    } finally {
      setProgress(null);
    }
  };
  return (
    <>
      <Muted>{remote ? t("images.remoteHost") : t("images.localHost")}</Muted>
      <Button title={progress ? t("images.scanning", { progress }) : t("images.scan")} variant="secondary" disabled={progress !== null} onPress={scan} />
      {found && found.length === 0 ? <Muted>{t("images.scanNone")}</Muted> : null}
      {found?.map((f) => (
        <Pressable key={f.url} onPress={() => onPick(f.url)} style={{ paddingVertical: 6 }}>
          <Text style={{ color: colors.cyan }}>➜ {f.url}</Text>
        </Pressable>
      ))}
    </>
  );
}
