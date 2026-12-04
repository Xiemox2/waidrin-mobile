// SPDX-License-Identifier: AGPL-3.0-or-later
// The image apps that can run on this phone, as found in their public sources (v0.4.1):
// - Local Dream: https://github.com/xororz/local-dream — applicationId
//   "io.github.xororz.localdream" (app/build.gradle.kts). Native backend on 8081
//   (/generate, /health; BackendService.kt), host-mode control API on 8808
//   (/info, /models, /select, /status, /stop; remote/RemoteProtocol.kt).
// - Nightmare Mobile: https://github.com/AbrahamPaulJ/nightmare-mobile — applicationId
//   "com.abrah.nightmare". Local API on 8820 (api/ApiSettings.kt), Bearer token, GET /info
//   without token, Automatic1111's /sdapi/v1/txt2img (api/A1111.kt). Off by default.
// Neither app exports an intent to start its server or load a model (only the launcher
// and, in Nightmare, "share an image"), so Waidrin opens the app and waits for the server.
// Both apps are CC BY-NC 4.0: nothing of them is bundled, Waidrin only talks HTTP to them.

import type { ImageBackendKind, ImageSettings } from "./types";

export interface ImageApp {
  id: "localdream" | "nightmare";
  name: string;
  packageName: string;
  /** Official download page (GitHub releases). */
  downloadUrl: string;
}

export const IMAGE_APPS: Record<"localdream" | "nightmare", ImageApp> = {
  localdream: {
    id: "localdream",
    name: "Local Dream",
    packageName: "io.github.xororz.localdream",
    downloadUrl: "https://github.com/xororz/local-dream/releases",
  },
  nightmare: {
    id: "nightmare",
    name: "Nightmare Mobile",
    packageName: "com.abrah.nightmare",
    downloadUrl: "https://github.com/AbrahamPaulJ/nightmare-mobile/releases",
  },
};

/** Package names for the Android 11+ <queries> block (plugins/withPackageQueries.js). */
export const IMAGE_APP_PACKAGES = Object.values(IMAGE_APPS).map((a) => a.packageName);

export function imageAppFor(backend: ImageBackendKind): ImageApp | null {
  return backend === "localdream" || backend === "nightmare" ? IMAGE_APPS[backend] : null;
}

const LOCAL_HOST = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i;

/** True when the image server runs on this phone (so it competes with llama.rn for RAM / NPU). */
export function imageRunsOnPhone(s: ImageSettings): boolean {
  if (s.backend === "localdream") return LOCAL_HOST.test(s.localDreamUrl.trim());
  if (s.backend === "nightmare") return LOCAL_HOST.test(s.nightmareUrl.trim());
  if (s.backend === "a1111") return LOCAL_HOST.test(s.a1111Url.trim());
  return false;
}
