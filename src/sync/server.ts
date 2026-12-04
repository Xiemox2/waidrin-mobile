// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 LAN sync host: a small HTTP server on this phone (react-native-tcp-socket) that
// another phone pairs with using the code shown on screen. Local network only: requests
// from non-private addresses are refused, every call but /pair needs the session token.
// Experimental: the TCP library is a legacy native module running through RN's interop.

import Constants from "expo-constants";
import { getRandomBytes } from "expo-crypto";
import { getIpAddressAsync } from "expo-network";
import TcpSocket from "react-native-tcp-socket";
import { create } from "zustand";
import { gameZip, saves, storeSyncedGame } from "../game/controller";
import { getExtras } from "../game/store";
import { getSettings } from "../settings/store";
import { HttpError, type HttpRequest, httpResponse, isPrivateAddress, jsonBody, MAX_BODY, Pairing, parseHttpRequest, requestSize, SYNC_FORMAT, SYNC_VERSION } from "./protocol";

export interface HostState {
  running: boolean;
  address: string;
  port: number;
  code: string;
  log: string[];
  error: string;
}

export const useSyncHost = create<HostState>(() => ({ running: false, address: "", port: 0, code: "", log: [], error: "" }));

type TcpServer = ReturnType<typeof TcpSocket.createServer>;
let server: TcpServer | null = null;
let pairing: Pairing | null = null;

const log = (line: string) => {
  const time = new Date().toTimeString().slice(0, 8);
  useSyncHost.setState((s) => ({ log: [`${time} ${line}`, ...s.log].slice(0, 40) }));
};

export const deviceName = () => getSettings().sync.deviceName.trim() || Constants.deviceName || "Waidrin";

/** v0.6: extra routes (LAN multiplayer) registered by other modules; same pairing / token. */
type Route = (req: HttpRequest, who: string) => Promise<Uint8Array>;
const routes = new Map<string, Route>();
export function registerRoute(prefix: string, route: Route): void {
  routes.set(prefix, route);
}

async function handle(req: HttpRequest): Promise<Uint8Array> {
  const p = pairing;
  if (!p) throw new HttpError(500, "Server stopped");
  if (req.method === "GET" && req.path === "/info") return httpResponse(200, { format: SYNC_FORMAT, version: SYNC_VERSION, device: deviceName() });
  if (req.method === "POST" && req.path === "/pair") {
    const body = jsonBody<{ code?: string; device?: string }>(req);
    const token = p.pair(String(body.code ?? ""), String(body.device ?? "?"));
    log(`✓ ${body.device ?? "?"}`);
    return httpResponse(200, { token, device: deviceName(), format: SYNC_FORMAT, version: SYNC_VERSION });
  }
  const who = p.check(req.headers.authorization);
  for (const [prefix, route] of routes) if (req.path.startsWith(prefix)) return route(req, who);
  if (req.method === "GET" && req.path === "/manifest") {
    const list = await saves.list();
    return httpResponse(200, { device: deviceName(), saves: list.map((m) => ({ id: m.id, name: m.name, updatedAt: m.updatedAt })) });
  }
  const m = req.path.match(/^\/save\/([\w-]+)$/);
  if (m && req.method === "GET") {
    const { zip } = await gameZip(m[1]);
    log(`↑ ${who}: ${m[1]}`);
    return httpResponse(200, zip, "application/zip");
  }
  if (m && req.method === "PUT") {
    const meta = await storeSyncedGame(m[1], req.query.name || "?", req.body, req.query.copy === "1", req.query.suffix ?? "");
    log(`↓ ${who}: ${meta.name}`);
    return httpResponse(200, { id: meta.id, updatedAt: meta.updatedAt });
  }
  if (req.method === "GET" && req.path === "/library") {
    const extras = getExtras();
    // Avatars are files on this phone: not sent.
    return httpResponse(200, { cards: extras.cards.map(({ avatar: _a, ...c }) => c), lorebook: extras.lorebook });
  }
  throw new HttpError(404, "Not found");
}

function concat(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export async function startHost(): Promise<void> {
  if (server) return;
  const port = getSettings().sync.port || 8765;
  pairing = new Pairing((n) => getRandomBytes(n));
  const address = await getIpAddressAsync().catch(() => "");
  server = TcpSocket.createServer((socket) => {
    const remote = socket.remoteAddress;
    if (!isPrivateAddress(remote)) {
      log(`✕ ${remote ?? "?"} (not local)`);
      socket.end(httpResponse(403, "Local network only"));
      return;
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    let need = 0;
    let done = false;
    socket.on("data", (data) => {
      if (done) return;
      const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      chunks.push(bytes.slice());
      total += bytes.length;
      if (total > MAX_BODY + 64 * 1024) {
        done = true;
        socket.end(httpResponse(413, "Too large"));
        return;
      }
      // Big uploads arrive in many chunks: only join them once the whole request is here.
      if (need === 0) {
        const joined = chunks.length === 1 ? chunks[0] : concat(chunks, total);
        chunks.splice(0, chunks.length, joined);
        need = requestSize(joined) ?? (total > 16 * 1024 ? total : 0);
      }
      if (need > 0 && total < need) return;
      let req: HttpRequest | null;
      try {
        req = parseHttpRequest(chunks.length === 1 ? chunks[0] : concat(chunks, total));
      } catch (e) {
        done = true;
        socket.end(httpResponse(e instanceof HttpError ? e.status : 400, e instanceof Error ? e.message : "Bad request"));
        return;
      }
      if (!req) return;
      done = true;
      handle(req)
        .then((res) => socket.end(res))
        .catch((e) => {
          const status = e instanceof HttpError ? e.status : 500;
          if (status >= 500) log(`! ${e instanceof Error ? e.message : String(e)}`);
          socket.end(httpResponse(status, { error: e instanceof Error ? e.message : String(e) }));
        });
    });
    socket.on("error", () => undefined);
  });
  server.on("error", (e) => useSyncHost.setState({ error: e instanceof Error ? e.message : String(e) }));
  await new Promise<void>((resolve, reject) => {
    const onError = (e: unknown) => reject(e instanceof Error ? e : new Error(String(e)));
    server?.once("error", onError);
    server?.listen({ port, host: "0.0.0.0", reuseAddress: true }, () => {
      server?.off("error", onError);
      resolve();
    });
  }).catch((e) => {
    server = null;
    pairing = null;
    throw e;
  });
  useSyncHost.setState({ running: true, address, port, code: pairing.code, error: "", log: [] });
  log(`● ${address || "?"}:${port}`);
}

export function stopHost(): void {
  server?.close();
  server = null;
  pairing = null;
  useSyncHost.setState({ running: false, code: "" });
}
