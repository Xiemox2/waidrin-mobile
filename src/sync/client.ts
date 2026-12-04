// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 LAN sync client: pair with the other phone's code, compare saves, then pull / push
// game ZIPs (same format as Export, images and vectors included). Conflicts are decided by
// the user: keep mine, take theirs or keep both.

import AsyncStorage from "@react-native-async-storage/async-storage";
import { fetch as expoFetch } from "expo/fetch";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { cardFingerprint } from "../game/cardBatch";
import { gameZip, saves, storeSyncedGame } from "../game/controller";
import { upsertEntry } from "../game/lorebook";
import { updateExtras } from "../game/store";
import type { CharacterCard, LoreEntry } from "../game/types";
import { getSettings } from "../settings/store";
import { type PlannedItem, planSync, type SyncItem, type SyncRecord, isPrivateAddress, DEFAULT_SYNC_PORT } from "./protocol";
import { deviceName } from "./server";

interface ClientState {
  /** host:port → token */
  tokens: Record<string, string>;
  /** host device name → save id → record */
  records: Record<string, Record<string, SyncRecord>>;
}

export const useSyncClient = create<ClientState>()(
  persist(() => ({ tokens: {}, records: {} }) as ClientState, { name: "waidrin-mobile-sync", version: 1, storage: createJSONStorage(() => AsyncStorage) }),
);

/** "192.168.1.20" or "192.168.1.20:8765" → base URL. Only private addresses are allowed. */
export function hostUrl(input: string): string {
  const clean = input.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const [host, port] = clean.split(":");
  if (!isPrivateAddress(host)) throw new Error("Only local network addresses (192.168.x.x, 10.x.x.x…) are allowed");
  return `http://${host}:${port || DEFAULT_SYNC_PORT}`;
}

export async function call(base: string, path: string, init: { method?: string; body?: Uint8Array | string; json?: unknown } = {}, timeoutMs = 120_000): Promise<Response> {
  const token = useSyncClient.getState().tokens[base];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await expoFetch(`${base}${path}`, {
      method: init.method ?? "GET",
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.json !== undefined ? { "Content-Type": "application/json" } : init.body ? { "Content-Type": "application/zip" } : {}) },
      // expo/fetch accepts Uint8Array bodies.
      body: (init.json !== undefined ? JSON.stringify(init.json) : init.body) as string | undefined,
      signal: controller.signal,
    });
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try {
        const j = (await res.json()) as { error?: string };
        if (j.error) message = j.error;
      } catch {
        // plain text
      }
      if (res.status === 401) {
        const { [base]: _drop, ...rest } = useSyncClient.getState().tokens;
        useSyncClient.setState({ tokens: rest });
      }
      throw new Error(message);
    }
    return res as unknown as Response;
  } finally {
    clearTimeout(timer);
  }
}

export async function pair(host: string, code: string): Promise<string> {
  const base = hostUrl(host);
  const res = await call(base, "/pair", { method: "POST", json: { code: code.trim(), device: deviceName() } }, 15_000);
  const body = (await res.json()) as { token: string; device: string };
  useSyncClient.setState((s) => ({ tokens: { ...s.tokens, [base]: body.token } }));
  getSettings().update((s) => ({ ...s, sync: { ...s.sync, lastHost: host.trim() } }));
  return body.device;
}

export const isPaired = (host: string) => {
  try {
    return !!useSyncClient.getState().tokens[hostUrl(host)];
  } catch {
    return false;
  }
};

export interface Comparison {
  base: string;
  device: string;
  plan: PlannedItem[];
}

export async function compare(host: string): Promise<Comparison> {
  const base = hostUrl(host);
  const res = await call(base, "/manifest", {}, 15_000);
  const remote = (await res.json()) as { device: string; saves: SyncItem[] };
  const local = (await saves.list()).map((m) => ({ id: m.id, name: m.name, updatedAt: m.updatedAt }));
  const records = useSyncClient.getState().records[remote.device] ?? {};
  return { base, device: remote.device, plan: planSync(local, remote.saves, records) };
}

function setRecord(device: string, id: string, rec: SyncRecord) {
  useSyncClient.setState((s) => ({ records: { ...s.records, [device]: { ...(s.records[device] ?? {}), [id]: rec } } }));
}

async function pull(c: Comparison, item: PlannedItem, asCopy: boolean) {
  const res = await call(c.base, `/save/${encodeURIComponent(item.id)}`);
  const zip = new Uint8Array(await res.arrayBuffer());
  const meta = await storeSyncedGame(item.id, item.remote?.name ?? item.name, zip, asCopy, ` (${c.device})`);
  if (!asCopy) setRecord(c.device, item.id, { local: meta.updatedAt, remote: item.remote?.updatedAt ?? 0 });
}

async function push(c: Comparison, item: PlannedItem, asCopy: boolean) {
  const { zip, meta } = await gameZip(item.id);
  const q = `name=${encodeURIComponent(meta.name)}${asCopy ? `&copy=1&suffix=${encodeURIComponent(` (${deviceName()})`)}` : ""}`;
  const res = await call(c.base, `/save/${encodeURIComponent(item.id)}?${q}`, { method: "PUT", body: zip }, 300_000);
  const body = (await res.json()) as { updatedAt: number };
  if (!asCopy) setRecord(c.device, item.id, { local: meta.updatedAt, remote: body.updatedAt });
}

export type Resolution = "mine" | "theirs" | "both" | "skip";

/** Runs the plan; `resolutions` decides each conflict (default: skip). Returns a short log. */
export async function runSync(c: Comparison, resolutions: Record<string, Resolution>, onStep?: (text: string) => void): Promise<string[]> {
  const out: string[] = [];
  for (const item of c.plan) {
    let action = item.action;
    const r = resolutions[item.id];
    if (action === "conflict") {
      if (!r || r === "skip") continue;
      if (r === "both") {
        onStep?.(item.name);
        try {
          // Each side keeps its own version and gets the other one as a copy.
          await pull(c, item, true);
          await push(c, item, true);
          setRecord(c.device, item.id, { local: item.local?.updatedAt ?? 0, remote: item.remote?.updatedAt ?? 0 });
          out.push(`⇄ ${item.name}`);
        } catch (e) {
          out.push(`✕ ${item.name}: ${e instanceof Error ? e.message : String(e)}`);
        }
        continue;
      }
      action = r === "mine" ? "push" : "pull";
    }
    if (action === "skip") continue;
    onStep?.(item.name);
    try {
      if (action === "pull") await pull(c, item, false);
      else await push(c, item, false);
      out.push(`${action === "pull" ? "↓" : "↑"} ${item.name}`);
    } catch (e) {
      out.push(`✕ ${item.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return out;
}

/** Merges the other device's current-game cards and lorebook into this device's current game. */
export async function mergeLibrary(host: string): Promise<{ cards: number; lore: number }> {
  const base = hostUrl(host);
  const res = await call(base, "/library", {}, 30_000);
  const lib = (await res.json()) as { cards: CharacterCard[]; lorebook: LoreEntry[] };
  let cards = 0;
  updateExtras((e) => {
    const seen = new Set(e.cards.map(cardFingerprint));
    const added = (lib.cards ?? []).filter((c) => c?.name && !seen.has(cardFingerprint(c)));
    cards = added.length;
    return { ...e, cards: [...e.cards, ...added], lorebook: (lib.lorebook ?? []).filter((x) => x?.title && x.content).reduce((list, x) => upsertEntry(list, x), e.lorebook) };
  });
  return { cards, lore: (lib.lorebook ?? []).length };
}
