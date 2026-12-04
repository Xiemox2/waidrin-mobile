// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6 local LAN multiplayer, basic version (pure). One phone hosts the game; other phones
// (paired through LAN sync) join as players. Everyone shares the protagonist ("the party")
// and acts in turns: host, player 1, player 2… An action from a player is only accepted on
// their turn; the host's app narrates it like its own and the turn moves on.
// Phase 6 brings roles / permissions / real time.

export const HOST_ID = "host";

export interface MpPlayer {
  id: string;
  name: string;
  joinedAt: number;
  lastSeen: number;
}

export interface MpPending {
  playerId: string;
  action: string;
  at: number;
}

export interface MpState {
  open: boolean;
  players: MpPlayer[];
  /** Index into players of whose turn it is. */
  turn: number;
  /** A player's action waiting to be narrated by the host. */
  pending: MpPending | null;
  round: number;
}

export const closedMp = (): MpState => ({ open: false, players: [], turn: 0, pending: null, round: 0 });

export function openMp(hostName: string, now = Date.now()): MpState {
  return { open: true, players: [{ id: HOST_ID, name: hostName.trim().slice(0, 30) || "Host", joinedAt: now, lastSeen: now }], turn: 0, pending: null, round: 1 };
}

export const MAX_PLAYERS = 6;
export const MAX_ACTION = 400;

export class MpError extends Error {
  constructor(
    public code: "closed" | "full" | "notJoined" | "notYourTurn" | "busy" | "empty",
    message: string,
  ) {
    super(message);
  }
}

export function joinMp(s: MpState, id: string, name: string, now = Date.now()): MpState {
  if (!s.open) throw new MpError("closed", "No multiplayer game is open on the host");
  const existing = s.players.find((p) => p.id === id);
  if (existing) return { ...s, players: s.players.map((p) => (p.id === id ? { ...p, name: name.trim().slice(0, 30) || p.name, lastSeen: now } : p)) };
  if (s.players.length >= MAX_PLAYERS) throw new MpError("full", "The game is full");
  return { ...s, players: [...s.players, { id, name: name.trim().slice(0, 30) || id.slice(0, 30), joinedAt: now, lastSeen: now }] };
}

export function leaveMp(s: MpState, id: string): MpState {
  const i = s.players.findIndex((p) => p.id === id);
  if (i <= 0) return s; // unknown, or the host (closing is separate)
  const players = s.players.filter((p) => p.id !== id);
  let turn = s.turn;
  if (i < turn) turn--;
  if (turn >= players.length) turn = 0;
  return { ...s, players, turn, pending: s.pending?.playerId === id ? null : s.pending };
}

export const currentPlayer = (s: MpState): MpPlayer | null => (s.open ? (s.players[s.turn] ?? null) : null);

export const isTurnOf = (s: MpState, id: string) => currentPlayer(s)?.id === id;

/** A player sends their action (validated). The host then narrates it. */
export function submitMp(s: MpState, id: string, action: string, now = Date.now()): MpState {
  if (!s.open) throw new MpError("closed", "No multiplayer game is open on the host");
  if (!s.players.some((p) => p.id === id)) throw new MpError("notJoined", "Join the game first");
  if (!isTurnOf(s, id)) throw new MpError("notYourTurn", "It is not your turn");
  if (s.pending) throw new MpError("busy", "An action is already being narrated");
  const text = action.replace(/\s+/g, " ").trim().slice(0, MAX_ACTION);
  if (!text) throw new MpError("empty", "Write an action");
  return { ...s, pending: { playerId: id, action: text, at: now } };
}

/** After a narration (host's own action or a player's): next player's turn. */
export function advanceMp(s: MpState): MpState {
  if (!s.open || s.players.length === 0) return s;
  const turn = (s.turn + 1) % s.players.length;
  return { ...s, turn, pending: null, round: turn === 0 ? s.round + 1 : s.round };
}

/** The text the narrator gets for a player's action (the party shares the protagonist). */
export function actionForNarration(s: MpState, p: MpPending): string {
  const name = s.players.find((x) => x.id === p.playerId)?.name ?? "?";
  return s.players.length > 1 ? `(${name}) ${p.action}` : p.action;
}

export interface MpView {
  open: boolean;
  players: { name: string; current: boolean }[];
  yourTurn: boolean;
  current: string;
  round: number;
  busy: boolean;
  /** Last narrations / actions (plain text), newest last. */
  story: { kind: "narration" | "action"; text: string }[];
  eventCount: number;
  world: string;
  protagonist: string;
}

/** What a player's phone shows (no secrets: no memory, director, lorebook…). */
export function viewFor(s: MpState, id: string, story: MpView["story"], extra: { busy: boolean; eventCount: number; world: string; protagonist: string }): MpView {
  const cur = currentPlayer(s);
  return {
    open: s.open,
    players: s.players.map((p) => ({ name: p.name, current: p.id === cur?.id })),
    yourTurn: !!cur && cur.id === id && !s.pending && !extra.busy,
    current: cur?.name ?? "",
    round: s.round,
    busy: extra.busy || !!s.pending,
    story: story.slice(-12),
    eventCount: extra.eventCount,
    world: extra.world,
    protagonist: extra.protagonist,
  };
}
