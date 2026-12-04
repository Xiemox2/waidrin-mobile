// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5.1 avatar renderer interface. Today only the 2D sprite renderer exists ("sprite2d").
// A Live2D / 3D renderer would register itself here with the same props (NOT implemented):
// it receives the current expression image/name and the gesture to play, and draws them its
// own way. Nothing else in the app needs to change.

import type { ComponentType } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import type { GestureName } from "./tags";

export interface AvatarGesture {
  /** Changes every time a gesture should be (re)played. */
  id: number;
  name: GestureName;
}

export interface AvatarRendererProps {
  /** Image of the current expression (sprite / avatar). */
  uri: string | null;
  /** "Eyes closed" frame for blinking, when the pack has one. */
  blinkUri?: string | null;
  /** Current expression name (for renderers that map it to a model parameter instead of an image). */
  expression?: string;
  gesture?: AvatarGesture | null;
  /** True while the text streams (a talking movement). */
  talking?: boolean;
  /** Idle breathing / blinking / gestures; false = only crossfade. */
  motion?: boolean;
  resizeMode?: "contain" | "cover";
  /** v0.6.1: a .vrm for this character → the 3D renderer is used (if enabled). */
  vrmUri?: string | null;
  /** v0.6.1: full body instead of the bust (3D companion mode). */
  fullBody?: boolean;
  style?: StyleProp<ViewStyle>;
}

export type AvatarRenderer = ComponentType<AvatarRendererProps>;

export const DEFAULT_RENDERER = "sprite2d";
const registry = new Map<string, AvatarRenderer>();

export function registerAvatarRenderer(id: string, renderer: AvatarRenderer): void {
  registry.set(id, renderer);
}

export function getAvatarRenderer(id: string = DEFAULT_RENDERER): AvatarRenderer | undefined {
  return registry.get(id) ?? registry.get(DEFAULT_RENDERER);
}
