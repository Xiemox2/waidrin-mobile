// SPDX-License-Identifier: AGPL-3.0-or-later
// Chat transports bound to the app's backends (API / LAN / on-device).

import { stripThinking } from "@waidrin/engine";
import { getDeviceBackend } from "../backends";
import { getHttpSettings, streamingFetch } from "../backends/http";
import { getSettings } from "../settings/store";
import { type ChatTransport, newCallId, OpenAIChatTransport, visibleText } from "./transport";

const apiTransport = new OpenAIChatTransport(() => getHttpSettings("api"), streamingFetch);
const lanTransport = new OpenAIChatTransport(() => getHttpSettings("lan"), streamingFetch);

const deviceTransport: ChatTransport = {
  async complete(request, onText, signal) {
    const result = await getDeviceBackend().chatCompletion(request, (t) => onText(visibleText(t)), signal);
    return {
      content: stripThinking(result.content),
      toolCalls: result.toolCalls.map((c) => ({ id: c.id || newCallId(), name: c.name, arguments: c.arguments })),
    };
  },
};

export function getChatTransport(): ChatTransport {
  const kind = getSettings().activeBackend;
  return kind === "device" ? deviceTransport : kind === "lan" ? lanTransport : apiTransport;
}

/** Input token budget for the conversation history. */
export function chatInputBudget(): number {
  const s = getSettings();
  const c = s.activeBackend === "device" ? s.device : s.activeBackend === "lan" ? s.lan : s.api;
  return Math.max(1024, c.contextLength - c.maxTokens);
}
