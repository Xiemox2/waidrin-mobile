// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1 3D avatar renderer: a WebView running three.js + @pixiv/three-vrm (bundled, works
// offline). Same props as the 2D renderer plus `vrmUri`: expressions from [expr:] tags →
// VRM blend shapes, gestures from [anim:] tags → bone animation, idle breathing / blinking /
// gaze, mouth flaps while text streams and approximate visemes while the TTS reads.

import * as FileSystem from "expo-file-system/legacy";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { WebView } from "react-native-webview";
import { useSpeaking } from "../../voice/speaking";
import type { AvatarRendererProps } from "../renderer";
import { visemeTimeline, vrmWeightsFor } from "./mapping";
import { VRM_VIEWER_HTML, VRM_VIEWER_VERSION } from "./viewerHtml.generated";

const CHUNK = 3 * 256 * 1024; // bytes per base64 chunk (multiple of 3)

let viewerPath: Promise<string> | null = null;
/** Writes the viewer page next to the VRM files once per version (file:// so XHR can read them). */
function viewerUri(): Promise<string> {
  if (!viewerPath) {
    viewerPath = (async () => {
      const dir = `${FileSystem.documentDirectory}vrm/`;
      const uri = `${dir}viewer-${VRM_VIEWER_VERSION}.html`;
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists) {
        await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => undefined);
        await FileSystem.writeAsStringAsync(uri, VRM_VIEWER_HTML);
      }
      return uri;
    })().catch((e) => {
      viewerPath = null;
      throw e;
    });
  }
  return viewerPath;
}

export interface VrmAvatarProps extends AvatarRendererProps {
  vrmUri: string;
  /** Full body instead of the bust (companion mode). */
  fullBody?: boolean;
  /** Called when the model cannot be shown (the caller falls back to 2D). */
  onFail?: (message: string) => void;
}

export function VrmAvatar({ vrmUri, expression, gesture, talking, motion = true, fullBody, style, onFail }: VrmAvatarProps) {
  const web = useRef<WebView>(null);
  const [page, setPage] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const speaking = useSpeaking();

  useEffect(() => {
    viewerUri().then(setPage, (e) => setError(String(e?.message ?? e)));
  }, []);

  const send = (cmd: unknown) => web.current?.injectJavaScript(`window.__waidrin && window.__waidrin(${JSON.stringify(cmd)}); true;`);

  // Load (or reload) the model once the page is ready.
  useEffect(() => {
    if (!ready) return;
    setLoaded(false);
    send({ type: "load", url: vrmUri });
  }, [ready, vrmUri]);

  useEffect(() => {
    if (loaded) send({ type: "expr", weights: vrmWeightsFor(expression) });
  }, [loaded, expression]);
  useEffect(() => {
    if (loaded && gesture) send({ type: "gesture", name: gesture.name });
  }, [loaded, gesture?.id]);
  useEffect(() => {
    if (loaded) send({ type: "talk", on: !!talking });
  }, [loaded, talking]);
  useEffect(() => {
    if (loaded) send({ type: "motion", on: motion });
  }, [loaded, motion]);
  useEffect(() => {
    if (loaded) send({ type: "frame", full: !!fullBody });
  }, [loaded, fullBody]);
  useEffect(() => {
    if (!loaded) return;
    if (!speaking.active) send({ type: "speech", timeline: [] });
    else send({ type: "speech", timeline: visemeTimeline(speaking.text, speaking.charsPerSecond), elapsed: Date.now() - speaking.startedAt });
  }, [loaded, speaking.id, speaking.active]);

  /** Fallback when the WebView cannot read the file: send it in base64 chunks. */
  const sendChunks = async () => {
    const info = await FileSystem.getInfoAsync(vrmUri);
    const size = info.exists && "size" in info ? Number(info.size) : 0;
    if (!size) throw new Error("VRM file not found");
    const n = Math.ceil(size / CHUNK);
    for (let i = 0; i < n; i++) {
      const data = await FileSystem.readAsStringAsync(vrmUri, { encoding: FileSystem.EncodingType.Base64, position: i * CHUNK, length: CHUNK });
      send({ type: "chunk", i, n, data });
    }
  };

  const onMessage = (raw: string) => {
    let msg: { type?: string; message?: string; fallback?: boolean };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.type === "ready") setReady(true);
    else if (msg.type === "loaded") {
      setLoaded(true);
      setError("");
    } else if (msg.type === "error") {
      if (msg.fallback) {
        sendChunks().catch((e) => {
          setError(String(e?.message ?? e));
          onFail?.(String(e?.message ?? e));
        });
      } else {
        setError(msg.message ?? "error");
        onFail?.(msg.message ?? "error");
      }
    }
  };

  return (
    <View style={[{ overflow: "hidden" }, style]} pointerEvents="none">
      {page ? (
        <WebView
          ref={web}
          source={{ uri: page }}
          originWhitelist={["*"]}
          allowFileAccess
          allowFileAccessFromFileURLs
          allowUniversalAccessFromFileURLs
          javaScriptEnabled
          androidLayerType="hardware"
          style={{ flex: 1, backgroundColor: "transparent" }}
          containerStyle={{ backgroundColor: "transparent" }}
          onMessage={(e) => onMessage(e.nativeEvent.data)}
          onError={(e) => {
            setError(e.nativeEvent.description);
            onFail?.(e.nativeEvent.description);
          }}
          scrollEnabled={false}
        />
      ) : null}
      {error ? <Text style={{ position: "absolute", bottom: 4, left: 4, right: 4, color: "#f88", fontSize: 11 }}>VRM: {error}</Text> : null}
    </View>
  );
}
