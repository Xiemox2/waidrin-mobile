// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.7.0 Layla-style building blocks: icon rows for hubs, section titles, top tabs for dense screens.
import Ionicons from "@expo/vector-icons/Ionicons";
import type { ComponentProps, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, View } from "react-native";
import { openPanel, PANELS, type PanelId } from "../navigation";
import { colors } from "../theme";

export type IconName = ComponentProps<typeof Ionicons>["name"];

export function Icon({ name, size = 22, color }: { name: string; size?: number; color?: string }) {
  return <Ionicons name={name as IconName} size={size} color={color ?? colors.text} />;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700", letterSpacing: 0.8, textTransform: "uppercase", marginTop: 18, marginBottom: 6, marginLeft: 4 }}>{children}</Text>;
}

/** A rounded group of rows (iOS / Layla settings style). */
export function RowGroup({ children }: { children: ReactNode }) {
  return <View style={{ backgroundColor: colors.panel, borderRadius: 16, overflow: "hidden", borderWidth: 1, borderColor: colors.border }}>{children}</View>;
}

export function HubRow({ icon, title, hint, onPress, badge, last }: { icon: string; title: string; hint?: string; onPress: () => void; badge?: boolean; last?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      android_ripple={{ color: colors.panelAlt }}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", paddingVertical: 12, paddingHorizontal: 14, gap: 14, opacity: pressed ? 0.7 : 1, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.border })}
    >
      <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: colors.panelAlt, alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={20} color={colors.gold} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontSize: 16, fontWeight: "600" }}>
          {title}
          {badge ? <Text style={{ color: colors.red }}> ●</Text> : null}
        </Text>
        {hint ? (
          <Text style={{ color: colors.muted, fontSize: 13, marginTop: 1 }} numberOfLines={2}>
            {hint}
          </Text>
        ) : null}
      </View>
      <Icon name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}

/** Row that opens a panel, with its icon/title/hint from PANELS (overridable). */
export function PanelRow({ id, title, icon, hint, last }: { id: PanelId; title?: string; icon?: string; hint?: string; last?: boolean }) {
  const { t } = useTranslation();
  const meta = PANELS[id];
  const h = hint ?? meta.hint;
  return <HubRow icon={icon ?? meta.icon} title={t(title ?? meta.title)} hint={h ? t(h) : undefined} onPress={() => openPanel(id)} last={last} />;
}

/** Top tabs to split a dense screen. */
export function TopTabs<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: string; icon?: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 8 }}>
      {tabs.map((tab) => {
        const on = tab.value === value;
        return (
          <Pressable
            key={tab.value}
            onPress={() => onChange(tab.value)}
            style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: on ? colors.gold : colors.panel, borderWidth: 1, borderColor: on ? colors.gold : colors.border }}
          >
            {tab.icon ? <Icon name={tab.icon} size={16} color={on ? colors.onAccent : colors.muted} /> : null}
            <Text style={{ color: on ? colors.onAccent : colors.text, fontWeight: "600" }}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
