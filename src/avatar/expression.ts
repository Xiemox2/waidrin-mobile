// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5.1 which expression a piece of text calls for (pure): the model's last [expr:] tag for
// the character, or the keyword classifier when the model emitted none (or control is off).

import { classifyEmotion } from "../vn/emotion";
import { type AvatarDirective, expressionAt, gesturesIn, type GestureName, parseAvatarTags } from "./tags";

export interface LiveExpression {
  expression: string;
  /** True when it came from a model tag (false = keyword classifier). */
  fromModel: boolean;
  /** Visible text (tags removed). */
  text: string;
  directives: AvatarDirective[];
  /** Gestures aimed at the character so far (empty when model control is off). */
  gestures: GestureName[];
}

export function liveExpression(raw: string, name: string | null | undefined, modelControl: boolean): LiveExpression {
  const parsed = parseAvatarTags(raw);
  const fromTag = modelControl ? expressionAt(parsed.directives, name, Number.POSITIVE_INFINITY) : null;
  return {
    expression: fromTag ?? classifyEmotion(parsed.text.slice(-400)),
    fromModel: fromTag !== null,
    text: parsed.text,
    directives: parsed.directives,
    gestures: modelControl ? gesturesIn(parsed.directives, name, Number.POSITIVE_INFINITY) : [],
  };
}
