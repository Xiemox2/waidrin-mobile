// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.7.0 bottom tab bar (Layla style).
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import { TABS, type TabId } from "../navigation";
import { colors } from "../theme";
import { Icon } from "./Hub";

export function TabBar({ value, onChange, badges }: { value: TabId; onChange: (t: TabId) => void; badges?: Partial<Record<TabId, boolean>> }) {
  const { t } = useTranslation();
  return (
    <View style={{ flexDirection: "row", backgroundColor: colors.panel, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 6, paddingBottom: 8 }}>
      {TABS.map((tab) => {
        const on = tab.id === value;
        return (
          <Pressable key={tab.id} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(tab.id)} style={{ flex: 1, alignItems: "center", gap: 2 }}>
            <View style={{ paddingHorizontal: 16, paddingVertical: 3, borderRadius: 14, backgroundColor: on ? colors.panelAlt : "transparent" }}>
              <Icon name={on ? tab.icon : `${tab.icon}-outline`} size={22} color={on ? colors.gold : colors.muted} />
              {badges?.[tab.id] ? <View style={{ position: "absolute", top: 2, right: 10, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.red }} /> : null}
            </View>
            <Text style={{ color: on ? colors.gold : colors.muted, fontSize: 11, fontWeight: on ? "700" : "500" }}>{t(tab.label)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
