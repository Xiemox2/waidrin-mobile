// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1: "Tools: Auto / Required / This tool…" selector (Chat / Agent and game mode).

import { useTranslation } from "react-i18next";
import { View } from "react-native";
import type { ToolChoice } from "../chat/toolCommands";
import type { ToolManifest } from "../chat/tools";
import { Button, Label, Muted, Segmented } from "./ui";

type Kind = "auto" | "required" | "one";

export function ToolChoicePicker({
  value,
  onChange,
  tools,
}: {
  value: ToolChoice | undefined;
  onChange: (v: ToolChoice) => void;
  tools: ToolManifest[];
}) {
  const { t } = useTranslation();
  const kind: Kind = !value || value === "auto" ? "auto" : value === "required" ? "required" : "one";
  const selected = typeof value === "object" ? value.name : "";
  return (
    <View>
      <Label>{t("toolChoice.label")}</Label>
      <Segmented<Kind>
        value={kind}
        onChange={(k) => onChange(k === "auto" ? "auto" : k === "required" ? "required" : { name: selected || tools[0]?.name || "" })}
        options={[
          { value: "auto", label: t("toolChoice.auto") },
          { value: "required", label: t("toolChoice.required") },
          { value: "one", label: t("toolChoice.one") },
        ]}
      />
      {kind === "one" ? (
        tools.length === 0 ? (
          <Muted>{t("toolChoice.noTools")}</Muted>
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {tools.map((tool) => (
              <Button
                key={tool.name}
                title={tool.title || tool.name}
                variant={tool.name === selected ? "primary" : "ghost"}
                onPress={() => onChange({ name: tool.name })}
              />
            ))}
          </View>
        )
      ) : null}
      <Muted>{t(`toolChoice.hint_${kind}`)}</Muted>
      <Muted>{t("toolChoice.commandsHint")}</Muted>
    </View>
  );
}
