import { getOrLoad } from "@/lib/cache";
import { compareComposerVersions, parseComposerVersion } from "@/lib/composer-constraint";
import { fetchJson } from "@/lib/http";

/** Official Packagist metadata for yiisoft/yii2 (Composer v2 API). */
export const YII2_PACKAGIST_META = "https://repo.packagist.org/p2/yiisoft/yii2.json";
export const YII2_PACKAGE = "yiisoft/yii2";

export type Yii2Release = { version: string; time: string | null };

/** Accepts 2.0.49 or 2.0.12.1 (Yii2 uses four-part security releases). Leading "v" is allowed. */
export function normalizeYii2Version(input: string): string | null {
  let raw = input.trim();
  if (raw.startsWith("v") || raw.startsWith("V")) raw = raw.slice(1);
  if (!/^\d{1,3}\.\d{1,3}\.\d{1,4}(\.\d{1,4})?$/.test(raw)) return null;
  return raw
    .split(".")
    .map((part) => String(Number(part)))
    .join(".");
}

/** Keep stable releases only, newest first. Never adds versions that are not in the feed. */
export function parseYii2Releases(json: unknown): Yii2Release[] {
  if (!json || typeof json !== "object") return [];
  const packages = (json as { packages?: Record<string, unknown> }).packages;
  const list = packages?.[YII2_PACKAGE];
  if (!Array.isArray(list)) return [];
  const releases: Yii2Release[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const version = (item as { version?: unknown }).version;
    const time = (item as { time?: unknown }).time;
    if (typeof version !== "string") continue;
    const normalized = normalizeYii2Version(version);
    if (!normalized) continue; // skips RC/beta/dev entries
    releases.push({ version: normalized, time: typeof time === "string" ? time : null });
  }
  return releases.sort((a, b) => compareComposerVersions(parseComposerVersion(b.version)!, parseComposerVersion(a.version)!));
}

export type Yii2Position = {
  latest: Yii2Release | null;
  listed: boolean;
  isLatest: boolean;
  newerCount: number;
  releasedAt: string | null;
};

/** Where an entered version sits against the published stable releases. */
export function yii2Position(version: string, releases: Yii2Release[]): Yii2Position {
  const latest = releases[0] ?? null;
  const parsed = parseComposerVersion(version);
  const match = releases.find((release) => release.version === version) ?? null;
  const newerCount = parsed
    ? releases.filter((release) => compareComposerVersions(parseComposerVersion(release.version)!, parsed) > 0).length
    : 0;
  return {
    latest,
    listed: match !== null,
    isLatest: latest !== null && newerCount === 0 && match !== null,
    newerCount,
    releasedAt: match?.time ?? null,
  };
}

export async function loadYii2Releases(): Promise<{ releases: Yii2Release[]; retrievedAt: string; stale: boolean }> {
  const loaded = await getOrLoad({
    key: "yii2-packagist-releases",
    ttlMs: 6 * 60 * 60 * 1000,
    allowStale: true,
    load: async () => {
      const json = await fetchJson<unknown>(YII2_PACKAGIST_META, {}, { timeoutMs: 15_000, retries: 1, deadlineMs: 20_000 });
      const releases = parseYii2Releases(json);
      if (releases.length === 0) throw new Error("Packagist returned no stable yiisoft/yii2 releases");
      return releases;
    },
  });
  return { releases: loaded.data, retrievedAt: loaded.storedAt, stale: loaded.stale };
}
