// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6 LAN multiplayer — host side. Runs on the LAN sync server (same pairing code / token):
//   POST /mp/join {name}   GET /mp/state   POST /mp/action {action}   POST /mp/leave
// A player's action is narrated by this phone like its own, then the turn moves on.

import { getState } from "@waidrin/engine";
import { create } from "zustand";
import { stripAvatarTags } from "../avatar/tags";
import { stripDirectorLeak } from "../game/director";
import { runNext } from "../game/runner";
import { useRuntime } from "../game/store";
import { deviceName, registerRoute, startHost, useSyncHost } from "../sync/server";
import { HttpError, type HttpRequest, httpResponse, jsonBody } from "../sync/protocol";
import { actionForNarration, advanceMp, closedMp, HOST_ID, isTurnOf, joinMp, leaveMp, MpError, type MpState, openMp, submitMp, viewFor } from "./session";

export const useMpHost = create<{ state: MpState; lastError: string; log: string[] }>(() => ({ state: closedMp(), lastError: "", log: [] }));

const log = (line: string) => useMpHost.setState((s) => ({ log: [`${new Date().toTimeString().slice(0, 8)} ${line}`, ...s.log].slice(0, 30) }));
const set = (state: MpState) => useMpHost.setState({ state });

function storyView() {
  const events = getState().events;
  const out: { kind: "narration" | "action"; text: string }[] = [];
  for (const e of events.slice(-16)) {
    if (e.type === "narration" && e.text) out.push({ kind: "narration", text: stripDirectorLeak(stripAvatarTags(e.text)).replace(/\*\*/g, "") });
    else if (e.type === "action") out.push({ kind: "action", text: e.action });
  }
  return out;
}

async function route(req: HttpRequest, who: string): Promise<Uint8Array> {
  const s = useMpHost.getState().state;
  try {
    if (req.method === "POST" && req.path === "/mp/join") {
      const body = jsonBody<{ name?: string }>(req);
      set(joinMp(s, who, String(body.name ?? who)));
      log(`+ ${body.name ?? who}`);
    } else if (req.method === "POST" && req.path === "/mp/action") {
      const body = jsonBody<{ action?: string }>(req);
      set(submitMp(s, who, String(body.action ?? "")));
      log(`▶ ${who}`);
      void processPending();
    } else if (req.method === "POST" && req.path === "/mp/leave") {
      set(leaveMp(s, who));
      log(`- ${who}`);
    } else if (!(req.method === "GET" && req.path === "/mp/state")) {
      throw new HttpError(404, "Not found");
    }
  } catch (e) {
    if (e instanceof MpError) throw new HttpError(e.code === "notYourTurn" || e.code === "busy" ? 409 : 400, e.message);
    throw e;
  }
  const st = getState();
  const now = useMpHost.getState().state;
  const me = now.players.find((p) => p.id === who);
  if (me) set({ ...now, players: now.players.map((p) => (p.id === who ? { ...p, lastSeen: Date.now() } : p)) });
  return httpResponse(
    200,
    viewFor(useMpHost.getState().state, who, storyView(), { busy: useRuntime.getState().busy, eventCount: st.events.length, world: st.world?.name ?? "", protagonist: st.protagonist?.name ?? "" }),
  );
}

registerRoute("/mp/", route);

let processing = false;

/** Narrates a player's pending action (one at a time), then the next player's turn. */
export async function processPending(): Promise<void> {
  if (processing) return;
  const s = useMpHost.getState().state;
  if (!s.pending || useRuntime.getState().busy || getState().view !== "chat") return;
  processing = true;
  try {
    await runNext(actionForNarration(s, s.pending));
    set(advanceMp(useMpHost.getState().state));
    useMpHost.setState({ lastError: "" });
  } catch (e) {
    // The action is dropped; the same player can try again.
    set({ ...useMpHost.getState().state, pending: null });
    useMpHost.setState({ lastError: e instanceof Error ? e.message : String(e) });
  } finally {
    processing = false;
  }
}

// When the host finishes something else (busy → idle), a waiting action gets its turn.
useRuntime.subscribe((r, prev) => {
  if (prev.busy && !r.busy && useMpHost.getState().state.pending) void processPending();
});

export async function openMultiplayer(): Promise<void> {
  if (getState().view !== "chat") throw new Error("Start or load a game first");
  if (!useSyncHost.getState().running) await startHost();
  set(openMp(deviceName()));
  log("● open");
}

export function closeMultiplayer(): void {
  set(closedMp());
}

/** Game screen: may the host act now? (always, when multiplayer is closed) */
export const hostMayAct = (): boolean => {
  const s = useMpHost.getState().state;
  return !s.open || (isTurnOf(s, HOST_ID) && !s.pending);
};

/** Game screen: after the host's own action was narrated. */
export function afterHostAction(): void {
  const s = useMpHost.getState().state;
  if (s.open && isTurnOf(s, HOST_ID)) set(advanceMp(s));
}

/** Host skips a player who is away. */
export function skipTurn(): void {
  set(advanceMp(useMpHost.getState().state));
}
