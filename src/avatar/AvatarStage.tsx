// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5.1 2D sprite avatar with React Native's Animated (native driver): crossfade between
// expressions, idle breathing, blinking (only if the pack has an eyes-closed frame), a small
// "talking" bob while text streams, and gestures (nod, shake, jump, tremble…).

import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Image, StyleSheet, View } from "react-native";
import { BREATH, GESTURE_KEYFRAMES, TALK, blinkDelay } from "./motion";
import { type AvatarRendererProps, DEFAULT_RENDERER, getAvatarRenderer, registerAvatarRenderer } from "./renderer";
import { useSettings } from "../settings/store";
import { VrmAvatar } from "./vrm/VrmAvatar";

const fill = StyleSheet.absoluteFillObject;

export function SpriteAvatar({ uri, blinkUri, gesture, talking, motion = true, resizeMode = "contain", style }: AvatarRendererProps) {
  const [shown, setShown] = useState<{ cur: string | null; prev: string | null }>({ cur: uri, prev: null });
  const fade = useRef(new Animated.Value(1)).current;
  const dx = useRef(new Animated.Value(0)).current;
  const dy = useRef(new Animated.Value(0)).current;
  const rot = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(1)).current;
  const breath = useRef(new Animated.Value(0)).current;
  const talk = useRef(new Animated.Value(0)).current;
  const blink = useRef(new Animated.Value(0)).current;
  const running = useRef<Animated.CompositeAnimation | null>(null);
  const [gesturing, setGesturing] = useState(false);

  // Crossfade between expressions.
  useEffect(() => {
    if (uri === shown.cur) return;
    setShown((s) => ({ cur: uri, prev: s.cur }));
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(({ finished }) => {
      if (finished) setShown((s) => ({ ...s, prev: null }));
    });
  }, [uri, shown.cur, fade]);

  // Idle breathing.
  useEffect(() => {
    if (!motion) {
      breath.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, { toValue: 1, duration: BREATH.ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breath, { toValue: 0, duration: BREATH.ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [motion, breath]);

  // Talking while the text streams.
  useEffect(() => {
    if (!motion || !talking) {
      Animated.timing(talk, { toValue: 0, duration: 120, useNativeDriver: true }).start();
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(talk, { toValue: 1, duration: TALK.ms, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(talk, { toValue: 0, duration: TALK.ms, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [motion, talking, talk]);

  // Gestures: keyframes that always end at rest.
  const lastGesture = useRef(0);
  useEffect(() => {
    if (!motion || !gesture || gesture.id === lastGesture.current) return;
    lastGesture.current = gesture.id;
    running.current?.stop();
    dx.setValue(0);
    dy.setValue(0);
    rot.setValue(0);
    scale.setValue(1);
    const steps = GESTURE_KEYFRAMES[gesture.name].map((f) => {
      const o = { duration: f.ms, easing: Easing.inOut(Easing.quad), useNativeDriver: true };
      return Animated.parallel([
        Animated.timing(dx, { toValue: f.dx, ...o }),
        Animated.timing(dy, { toValue: f.dy, ...o }),
        Animated.timing(rot, { toValue: f.rot, ...o }),
        Animated.timing(scale, { toValue: f.scale, ...o }),
      ]);
    });
    setGesturing(true);
    const anim = Animated.sequence(steps);
    running.current = anim;
    anim.start(({ finished }) => {
      if (finished) setGesturing(false);
    });
  }, [gesture, motion, dx, dy, rot, scale]);

  // Blinking, only with an eyes-closed frame, and not while a gesture plays.
  useEffect(() => {
    if (!motion || !blinkUri || gesturing) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        Animated.sequence([
          Animated.timing(blink, { toValue: 1, duration: 60, useNativeDriver: true }),
          Animated.delay(80),
          Animated.timing(blink, { toValue: 0, duration: 70, useNativeDriver: true }),
        ]).start(schedule);
      }, blinkDelay(Math.random()));
    };
    schedule();
    return () => {
      clearTimeout(timer);
      blink.setValue(0);
    };
  }, [motion, blinkUri, gesturing, blink]);

  const rotate = rot.interpolate({ inputRange: [-360, 360], outputRange: ["-360deg", "360deg"] });
  const lift = Animated.add(breath.interpolate({ inputRange: [0, 1], outputRange: [0, -BREATH.lift] }), talk.interpolate({ inputRange: [0, 1], outputRange: [0, -TALK.lift] }));
  const breathe = Animated.add(breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + BREATH.scale] }), talk.interpolate({ inputRange: [0, 1], outputRange: [0, TALK.scale] }));

  return (
    <View style={[{ overflow: "visible" }, style]} pointerEvents="none">
      <Animated.View style={[fill, { transform: [{ translateX: dx }, { translateY: dy }, { translateY: lift }, { rotate }, { scale }, { scale: breathe }] }]}>
        {shown.prev ? <Image source={{ uri: shown.prev }} style={fill} resizeMode={resizeMode} /> : null}
        {shown.cur ? (
          <Animated.Image source={{ uri: shown.cur }} style={[fill, { opacity: fade }]} resizeMode={resizeMode} />
        ) : null}
        {blinkUri ? <Animated.Image source={{ uri: blinkUri }} style={[fill, { opacity: blink }]} resizeMode={resizeMode} /> : null}
      </Animated.View>
    </View>
  );
}

registerAvatarRenderer(DEFAULT_RENDERER, SpriteAvatar);

registerAvatarRenderer("vrm", (props: AvatarRendererProps) =>
  props.vrmUri ? <VrmAvatar {...props} vrmUri={props.vrmUri} /> : <SpriteAvatar {...props} />,
);

/**
 * The avatar: the 3D (VRM) renderer when the character has a .vrm and 3D is on (falls back
 * to the 2D sprite if the model fails to load), else the 2D sprite renderer.
 */
export function Avatar2D(props: AvatarRendererProps) {
  const use3d = useSettings((s) => s.avatar.use3d !== false);
  const [failed, setFailed] = useState<string | null>(null);
  if (props.vrmUri && use3d && failed !== props.vrmUri) {
    const uri = props.vrmUri;
    return <VrmAvatar {...props} vrmUri={uri} onFail={() => setFailed(uri)} />;
  }
  const Renderer = getAvatarRenderer() ?? SpriteAvatar;
  return <Renderer {...props} />;
}
