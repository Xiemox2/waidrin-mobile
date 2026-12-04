// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.5 LAN sync protocol (pure): a tiny HTTP/1.1 parser and writer for the phone-hosted
// server, pairing with a 6-digit code (→ random token, lockout after 5 wrong codes),
// private-network address check and the sync plan (push / pull / conflict / skip).

import { strFromU8, strToU8 } from "fflate";

export const SYNC_FORMAT = "waidrin-mobile-sync";
export const SYNC_VERSION = 1;
export const DEFAULT_SYNC_PORT = 8765;
/** Largest request body accepted (a game ZIP with images). */
export const MAX_BODY = 200 * 1024 * 1024;

export interface HttpRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: Uint8Array;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function indexOfHeaderEnd(buf: Uint8Array): number {
  for (let i = 0; i + 3 < buf.length; i++) if (buf[i] === 13 && buf[i + 1] === 10 && buf[i + 2] === 13 && buf[i + 3] === 10) return i;
  return -1;
}

/** Total size of the request once its headers have arrived (null before), to avoid re-parsing big bodies. */
export function requestSize(buf: Uint8Array): number | null {
  const end = indexOfHeaderEnd(buf);
  if (end < 0) return null;
  const m = strFromU8(buf.subarray(0, end), true).match(/\r\ncontent-length:\s*(\d+)/i);
  return end + 4 + (m ? Number.parseInt(m[1], 10) : 0);
}

/** Parses a request from the bytes received so far; null while it is incomplete. */
export function parseHttpRequest(buf: Uint8Array, maxBody = MAX_BODY): HttpRequest | null {
  const end = indexOfHeaderEnd(buf);
  if (end < 0) {
    if (buf.length > 16 * 1024) throw new HttpError(431, "Headers too large");
    return null;
  }
  const head = strFromU8(buf.subarray(0, end), true).split("\r\n");
  const [method, target, version] = (head[0] ?? "").split(" ");
  if (!method || !target || !version?.startsWith("HTTP/1.")) throw new HttpError(400, "Bad request line");
  const headers: Record<string, string> = {};
  for (const line of head.slice(1)) {
    const colon = line.indexOf(":");
    if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  if (headers["transfer-encoding"]) throw new HttpError(411, "Chunked bodies are not supported");
  const length = headers["content-length"] ? Number.parseInt(headers["content-length"], 10) : 0;
  if (!Number.isFinite(length) || length < 0) throw new HttpError(400, "Bad Content-Length");
  if (length > maxBody) throw new HttpError(413, "Body too large");
  if (buf.length < end + 4 + length) return null;
  const [rawPath, rawQuery = ""] = target.split("?");
  const query: Record<string, string> = {};
  for (const pair of rawQuery.split("&").filter(Boolean)) {
    const [k, v = ""] = pair.split("=");
    try {
      query[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, " "));
    } catch {
      throw new HttpError(400, "Bad query");
    }
  }
  return { method: method.toUpperCase(), path: rawPath, query, headers, body: buf.slice(end + 4, end + 4 + length) };
}

const REASONS: Record<number, string> = { 200: "OK", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 409: "Conflict", 411: "Length Required", 413: "Payload Too Large", 429: "Too Many Requests", 431: "Request Header Fields Too Large", 500: "Internal Server Error" };

export function httpResponse(status: number, body: Uint8Array | string | object, contentType?: string): Uint8Array {
  const bytes = body instanceof Uint8Array ? body : strToU8(typeof body === "string" ? body : JSON.stringify(body));
  const type = contentType ?? (body instanceof Uint8Array ? "application/octet-stream" : typeof body === "string" ? "text/plain; charset=utf-8" : "application/json");
  const head = strToU8(`HTTP/1.1 ${status} ${REASONS[status] ?? "OK"}\r\nContent-Type: ${type}\r\nContent-Length: ${bytes.length}\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n`);
  const out = new Uint8Array(head.length + bytes.length);
  out.set(head, 0);
  out.set(bytes, head.length);
  return out;
}

export const jsonBody = <T>(req: HttpRequest): T => {
  try {
    return JSON.parse(strFromU8(req.body)) as T;
  } catch {
    throw new HttpError(400, "Bad JSON");
  }
};

// --- Security ----------------------------------------------------------------------------

/** Same-length string compare that does not stop at the first difference. */
export function constantTimeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i % (a.length || 1)) || 0) ^ (b.charCodeAt(i % (b.length || 1)) || 0);
  return diff === 0;
}

/** True for loopback, private (RFC 1918 / ULA) and link-local addresses: LAN only. */
export function isPrivateAddress(address: string | undefined): boolean {
  if (!address) return false;
  let ip = address.trim().toLowerCase();
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  return ip === "::1" || /^f[cd][0-9a-f]{2}:/.test(ip) || /^fe[89ab][0-9a-f]:/.test(ip);
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** Pairing: the host shows a 6-digit code; a device that sends it gets a session token. */
export class Pairing {
  readonly code: string;
  private tokens = new Map<string, string>();
  private failures = 0;
  private lockedUntil = 0;

  constructor(
    private readonly random: (n: number) => Uint8Array,
    code?: string,
  ) {
    const r = random(4);
    this.code = code ?? String(((r[0] << 24) | (r[1] << 16) | (r[2] << 8) | r[3]) >>> 0).padStart(10, "0").slice(-6);
  }

  /** Returns a token, or throws 401 (wrong code) / 429 (locked after 5 wrong codes, 5 min). */
  pair(code: string, device: string, now = Date.now()): string {
    if (now < this.lockedUntil) throw new HttpError(429, "Too many wrong codes; try again later");
    if (!constantTimeEqual(String(code).trim(), this.code)) {
      this.failures++;
      if (this.failures >= 5) {
        this.failures = 0;
        this.lockedUntil = now + 5 * 60_000;
      }
      throw new HttpError(401, "Wrong pairing code");
    }
    this.failures = 0;
    const token = hex(this.random(24));
    this.tokens.set(token, device.slice(0, 60) || "?");
    return token;
  }

  /** Device name for a valid "Bearer <token>" header; throws 401 otherwise. */
  check(authorization: string | undefined): string {
    const token = (authorization ?? "").replace(/^Bearer\s+/i, "").trim();
    for (const [t, device] of this.tokens) if (constantTimeEqual(t, token)) return device;
    throw new HttpError(401, "Not paired");
  }

  get paired(): number {
    return this.tokens.size;
  }
}

// --- Sync plan --------------------------------------------------------------------------------

export interface SyncItem {
  id: string;
  name: string;
  updatedAt: number;
}

/** What both sides looked like after the last sync of a save (updatedAt values). */
export interface SyncRecord {
  local: number;
  remote: number;
}

export type SyncAction = "push" | "pull" | "conflict" | "skip";

export interface PlannedItem {
  id: string;
  name: string;
  action: SyncAction;
  local?: SyncItem;
  remote?: SyncItem;
}

/**
 * Per save: only here → push, only there → pull; on both sides, the side changed since
 * the last sync wins; both changed (or never synced and different) → conflict.
 */
export function planSync(local: SyncItem[], remote: SyncItem[], records: Record<string, SyncRecord>): PlannedItem[] {
  const byId = new Map<string, { local?: SyncItem; remote?: SyncItem }>();
  for (const l of local) byId.set(l.id, { local: l });
  for (const r of remote) byId.set(r.id, { ...(byId.get(r.id) ?? {}), remote: r });
  const out: PlannedItem[] = [];
  for (const [id, { local: l, remote: r }] of byId) {
    const name = (l ?? r)?.name ?? id;
    let action: SyncAction;
    if (l && !r) action = "push";
    else if (r && !l) action = "pull";
    else if (l && r) {
      const rec = records[id];
      if (!rec) action = l.updatedAt === r.updatedAt ? "skip" : "conflict";
      else {
        const localChanged = l.updatedAt > rec.local;
        const remoteChanged = r.updatedAt > rec.remote;
        action = localChanged && remoteChanged ? "conflict" : localChanged ? "push" : remoteChanged ? "pull" : "skip";
      }
    } else continue;
    out.push({ id, name, action, local: l, remote: r });
  }
  const order: Record<SyncAction, number> = { conflict: 0, pull: 1, push: 2, skip: 3 };
  return out.sort((a, b) => order[a.action] - order[b.action] || a.name.localeCompare(b.name));
}
