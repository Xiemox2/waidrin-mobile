// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5.1 hook: turns a (streaming) text with avatar tags into what to draw: sprite, blink
// frame, a gesture to play (once each, as it arrives) and the talking flag.

import { useEffect, useRef, useState } from "react";
import { useSettings } from "../settings/store";
import { blinkSprite, spriteFor, useAvatar, useSprites } from "../vn/library";
import { liveExpression } from "./expression";
import type { AvatarGesture } from "./renderer";

export interface LiveAvatar {
  uri: string | null;
  blinkUri: string | null;
  expression: string;
  gesture: AvatarGesture | null;
  talking: boolean;
  motion: boolean;
}

/**
 * @param raw text as the model wrote it (with tags), possibly still streaming
 * @param messageKey changes when a different message starts; gestures of a message that is
 *   already complete when first shown are not replayed
 */
export function useAvatarLive(opts: { raw: string; name: string | null; streaming: boolean; messageKey: string }): LiveAvatar {
  const { modelControl, motion } = useSettings((s) => s.avatar);
  const sets = useSprites((s) => s.sets);
  const base = useAvatar(opts.name);
  const live = liveExpression(opts.raw, opts.name, modelControl);
  const uri = (opts.name ? spriteFor(sets, opts.name, live.expression) : null) ?? base;
  const blinkUri = opts.name ? blinkSprite(sets, opts.name) : null;

  const [gesture, setGesture] = useState<AvatarGesture | null>(null);
  const seen = useRef({ key: "", count: 0 });
  const seq = useRef(0);
  const total = live.gestures.length;
  const latest = live.gestures[total - 1];
  useEffect(() => {
    if (seen.current.key !== opts.messageKey) seen.current = { key: opts.messageKey, count: opts.streaming ? 0 : total };
    if (total > seen.current.count) {
      seen.current.count = total;
      if (opts.streaming && latest) setGesture({ id: ++seq.current, name: latest });
    }
  }, [opts.messageKey, opts.streaming, total, latest]);

  return { uri, blinkUri, expression: live.expression, gesture: motion ? gesture : null, talking: opts.streaming, motion };
}
