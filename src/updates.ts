// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1 update check: the engine (llama.cpp via llama.rn) is updated together with the APK
// (see docs/ENGINE-UPDATES.md for the planned in-app engine switching of Phase 6).

export const RELEASES_API = "https://api.github.com/repos/Xiemox2/waidrin-mobile/releases?per_page=8";

/** "v0.6.0-fase5" / "0.6.1" → [0, 6, 1] (null if not a version). */
export function parseVersion(tag: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)(?:\.(\d+))?/.exec(tag.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null;
}

export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

export interface ReleaseInfo {
  tag: string;
  url: string;
  prerelease: boolean;
  publishedAt: string;
  apk: string | null;
}

/** The newest release in a GitHub releases list (drafts skipped). */
export function newestRelease(list: unknown): ReleaseInfo | null {
  if (!Array.isArray(list)) return null;
  const items = list
    .filter((r) => r && typeof r.tag_name === "string" && !r.draft && parseVersion(r.tag_name))
    .map((r) => ({
      tag: String(r.tag_name),
      url: String(r.html_url ?? ""),
      prerelease: !!r.prerelease,
      publishedAt: String(r.published_at ?? ""),
      apk: (Array.isArray(r.assets) ? r.assets : []).find((a: { name?: string }) => a?.name?.endsWith(".apk"))?.browser_download_url ?? null,
    }));
  items.sort((a, b) => compareVersions(b.tag, a.tag) || b.publishedAt.localeCompare(a.publishedAt));
  return items[0] ?? null;
}

export async function checkForUpdate(current: string, fetchImpl: (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>) {
  const res = await fetchImpl(RELEASES_API);
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
  const latest = newestRelease(await res.json());
  return { latest, newer: !!latest && compareVersions(latest.tag, current) > 0 };
}
