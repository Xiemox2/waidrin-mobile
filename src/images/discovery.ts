// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6: find Local Dream / Nightmare image servers on another device of the local network
// (e.g. a tablet). Scans this phone's /24 subnet on the apps' default ports with a short
// timeout. Pure apart from the injected fetch, so it is testable.

import { isPrivateAddress } from "../sync/protocol";

export type DiscoverableBackend = "localdream" | "nightmare";

export interface FoundServer {
  backend: DiscoverableBackend;
  url: string;
}

export const DISCOVERY_PORTS: Record<DiscoverableBackend, { port: number; path: string }> = {
  localdream: { port: 8081, path: "/health" },
  nightmare: { port: 8820, path: "/info" },
};

/** The other addresses of a private IPv4 /24 (empty for anything else). */
export function subnetHosts(ip: string): string[] {
  const m = ip.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m || !isPrivateAddress(ip.trim())) return [];
  const prefix = `${m[1]}.${m[2]}.${m[3]}`;
  const own = Number(m[4]);
  const out: string[] = [];
  for (let i = 1; i <= 254; i++) if (i !== own) out.push(`${prefix}.${i}`);
  return out;
}

type FetchLike = (url: string, init: { method: string; signal?: AbortSignal }) => Promise<{ ok: boolean; text(): Promise<string> }>;

async function answers(fetchFn: FetchLike, backend: DiscoverableBackend, url: string, timeoutMs: number): Promise<boolean> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetchFn(`${url}${DISCOVERY_PORTS[backend].path}`, { method: "GET", signal: ac.signal });
    if (!r.ok) return false;
    if (backend === "nightmare") {
      try {
        return (JSON.parse(await r.text()) as { app?: string }).app === "nightmare";
      } catch {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverImageServers(opts: {
  ip: string;
  fetch: FetchLike;
  backends?: DiscoverableBackend[];
  timeoutMs?: number;
  concurrency?: number;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<FoundServer[]> {
  const backends = opts.backends ?? ["localdream", "nightmare"];
  const jobs = subnetHosts(opts.ip).flatMap((host) => backends.map((backend) => ({ backend, url: `http://${host}:${DISCOVERY_PORTS[backend].port}` })));
  const found: FoundServer[] = [];
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < jobs.length && !opts.signal?.aborted) {
      const job = jobs[next++];
      if (await answers(opts.fetch, job.backend, job.url, opts.timeoutMs ?? 700)) found.push(job);
      opts.onProgress?.(++done, jobs.length);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency ?? 24) }, worker));
  return found.sort((a, b) => a.url.localeCompare(b.url));
}
