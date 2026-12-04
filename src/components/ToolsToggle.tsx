// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5.1: a "use tools" switch. Turning it on shows the warning first; off is immediate.

import { useTranslation } from "react-i18next";
import { Toggle } from "./ui";
import { switchTools } from "./toolsWarning";

export function ToolsToggle({ value, onApply, label }: { value: boolean; onApply: (on: boolean, confirmedAt: number) => void | Promise<void>; label?: string }) {
  const { t } = useTranslation();
  return <Toggle label={label ?? t("toolsWarning.toggle")} value={value} onChange={(next) => void switchTools(next, onApply)} />;
}
