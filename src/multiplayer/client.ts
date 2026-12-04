// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6 LAN multiplayer — player side (pair first, like LAN sync).

import { call, hostUrl } from "../sync/client";
import type { MpView } from "./session";

export async function mpJoin(host: string, name: string): Promise<MpView> {
  const res = await call(hostUrl(host), "/mp/join", { method: "POST", json: { name } }, 15_000);
  return (await res.json()) as MpView;
}

export async function mpState(host: string): Promise<MpView> {
  const res = await call(hostUrl(host), "/mp/state", {}, 10_000);
  return (await res.json()) as MpView;
}

export async function mpAction(host: string, action: string): Promise<MpView> {
  const res = await call(hostUrl(host), "/mp/action", { method: "POST", json: { action } }, 15_000);
  return (await res.json()) as MpView;
}

export async function mpLeave(host: string): Promise<void> {
  await call(hostUrl(host), "/mp/leave", { method: "POST", json: {} }, 10_000).catch(() => undefined);
}
