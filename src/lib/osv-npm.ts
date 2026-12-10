import { createHash } from "node:crypto";
import { getOrLoad } from "@/lib/cache";
import { compareComposerVersions, parseComposerVersion } from "@/lib/composer-constraint";
import { fetchWithRetry } from "@/lib/http";
import { isValidNpmPackageName, normalizeNpmVersion, type NpmLockPackage } from "@/lib/package-lock";
import { log } from "@/lib/log";

/** OSV.dev (Google's open vulnerability database, which includes GitHub Security Advisories for npm). */
const OSV_QUERYBATCH_URL = "https://api.osv.dev/v1/querybatch";
const OSV_VULN_URL = "https://api.osv.dev/v1/vulns/";
const USER_AGENT = "PHP-Security-Checker/1.0 (+https://php-security-checker.vercel.app; mailto=raghavji2050@gmail.com)";
const QUERY_BATCH_SIZE = 200;
const MAX_PAGE_ROUNDS = 3;
const DETAIL_CONCURRENCY = 8;
const MAX_DETAIL_FETCHES = 150;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
export const MAX_NPM_API_PACKAGES = 1500;

const VULN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export type NpmPackageInput = { name: string; version: string; isDev?: boolean };

export type NpmFinding = {
  packageName: string;
  installedVersion: string;
  isDev: boolean;
  advisoryId: string;
  title: string | null;
  osvUrl: string;
  cve: string | null;
  cveUrl: string | null;
  ghsaUrl: string | null;
  severity: string | null;
  fixedVersions: string[];
  updateCommand: string | null;
  /** True when the advisory details could not be loaded; only the id and link are shown. */
  detailsMissing: boolean;
};

export type NpmAuditResult = {
  checkedAt: string;
  packageCount: number;
  affectedCount: number;
  advisoryCount: number;
  findings: NpmFinding[];
  updateCommands: string[];
  stale: boolean;
  detailsIncomplete: boolean;
  source: "osv";
};

type BatchQuery = { package: { ecosystem: "npm"; name: string }; version: string; page_token?: string };
type BatchResult = { vulns?: { id?: unknown }[]; next_page_token?: unknown };
type BatchResponse = { results?: BatchResult[] };

type OsvAffected = {
  package?: { name?: unknown; ecosystem?: unknown };
  ranges?: { type?: unknown; events?: { introduced?: unknown; fixed?: unknown; last_affected?: unknown }[] }[];
};

export type OsvVulnDetail = {
  id: string;
  summary: string | null;
  aliases: string[];
  severity: string | null;
  withdrawn: boolean;
  affected: { name: string; fixed: string[] }[];
};

function hashKey(prefix: string, value: string): string {
  return `${prefix}:${createHash("sha256").update(value).digest("hex").slice(0, 24)}`;
}

async function postBatch(queries: BatchQuery[]): Promise<BatchResult[]> {
  const response = await fetchWithRetry(
    OSV_QUERYBATCH_URL,
    {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "user-agent": USER_AGENT },
      body: JSON.stringify({ queries }),
    },
    { timeoutMs: 20_000, retries: 2, deadlineMs: 35_000 },
  );
  if (!response.ok) throw new Error(`OSV querybatch returned HTTP ${response.status}`);
  const json = (await response.json()) as BatchResponse;
  const results = Array.isArray(json.results) ? json.results : [];
  // Pad so indexes always line up with the queries we sent.
  while (results.length < queries.length) results.push({});
  return results;
}

function idsOf(result: BatchResult | undefined): string[] {
  if (!result || !Array.isArray(result.vulns)) return [];
  return result.vulns
    .map((v) => (v && typeof v.id === "string" ? v.id : ""))
    .filter((id) => VULN_ID.test(id));
}

/** Query OSV for each package (chunked, cached by name@version, follows pagination for the rare large result). */
async function queryOsvBatch(packages: NpmLockPackage[]): Promise<{ ids: string[][]; stale: boolean }> {
  const keyOf = (p: NpmLockPackage) => `${p.name}@${p.version}`;
  const found = new Map<string, string[]>();
  let stale = false;

  for (let start = 0; start < packages.length; start += QUERY_BATCH_SIZE) {
    const chunk = packages.slice(start, start + QUERY_BATCH_SIZE);
    const queries: BatchQuery[] = chunk.map((p) => ({ package: { ecosystem: "npm", name: p.name }, version: p.version }));
    const key = hashKey(
      "osv-npm-batch",
      chunk
        .map(keyOf)
        .sort()
        .join("\n"),
    );
    const loaded = await getOrLoad({
      key,
      ttlMs: CACHE_TTL_MS,
      allowStale: true,
      load: async () => {
        // Keyed by name@version so the cached value is independent of request order.
        const out: Record<string, string[]> = {};
        chunk.forEach((p) => {
          out[keyOf(p)] = [];
        });
        let pending: { index: number; token?: string }[] = queries.map((_, index) => ({ index }));
        for (let round = 0; round < MAX_PAGE_ROUNDS && pending.length > 0; round += 1) {
          const pageQueries = pending.map(({ index, token }) =>
            token ? { ...queries[index], page_token: token } : queries[index],
          );
          const results = await postBatch(pageQueries);
          const next: { index: number; token?: string }[] = [];
          pending.forEach(({ index }, i) => {
            const list = out[keyOf(chunk[index])];
            for (const id of idsOf(results[i])) if (!list.includes(id)) list.push(id);
            const token = results[i]?.next_page_token;
            if (typeof token === "string" && token) next.push({ index, token });
          });
          pending = next;
        }
        return out;
      },
    });
    for (const [k, v] of Object.entries(loaded.data)) found.set(k, v);
    if (loaded.stale) stale = true;
  }
  return { ids: packages.map((p) => found.get(keyOf(p)) ?? []), stale };
}

function parseDetail(id: string, json: unknown): OsvVulnDetail {
  const rec = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  const aliases = Array.isArray(rec.aliases) ? rec.aliases.filter((a): a is string => typeof a === "string") : [];
  const db = rec.database_specific && typeof rec.database_specific === "object" ? (rec.database_specific as Record<string, unknown>) : {};
  const severity = typeof db.severity === "string" && db.severity ? db.severity.toLowerCase() : null;

  const affected: { name: string; fixed: string[] }[] = [];
  if (Array.isArray(rec.affected)) {
    for (const item of rec.affected as OsvAffected[]) {
      const pkg = item?.package;
      if (!pkg || typeof pkg.name !== "string") continue;
      if (typeof pkg.ecosystem === "string" && pkg.ecosystem.toLowerCase() !== "npm") continue;
      const fixed: string[] = [];
      for (const range of Array.isArray(item.ranges) ? item.ranges : []) {
        for (const event of Array.isArray(range?.events) ? range.events : []) {
          if (typeof event?.fixed === "string" && event.fixed && !fixed.includes(event.fixed)) fixed.push(event.fixed);
        }
      }
      affected.push({ name: pkg.name, fixed });
    }
  }

  return {
    id,
    summary: typeof rec.summary === "string" && rec.summary ? rec.summary : null,
    aliases,
    severity,
    withdrawn: typeof rec.withdrawn === "string" && rec.withdrawn.length > 0,
    affected,
  };
}

async function loadVulnDetail(id: string): Promise<{ detail: OsvVulnDetail; stale: boolean }> {
  const loaded = await getOrLoad({
    key: `osv-vuln:${id}`,
    ttlMs: CACHE_TTL_MS,
    allowStale: true,
    load: async () => {
      const response = await fetchWithRetry(
        `${OSV_VULN_URL}${encodeURIComponent(id)}`,
        { headers: { accept: "application/json", "user-agent": USER_AGENT } },
        { timeoutMs: 10_000, retries: 1, deadlineMs: 18_000 },
      );
      if (!response.ok) throw new Error(`OSV vuln ${id} returned HTTP ${response.status}`);
      return parseDetail(id, await response.json());
    },
  });
  return { detail: loaded.data, stale: loaded.stale };
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next;
      next += 1;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return out;
}

export function severityRank(severity: string | null): number {
  switch ((severity ?? "").toLowerCase()) {
    case "critical":
      return 4;
    case "high":
      return 3;
    case "medium":
    case "moderate":
      return 2;
    case "low":
      return 1;
    default:
      return 0;
  }
}

function compareVersionsLoose(a: string, b: string): number | null {
  const pa = parseComposerVersion(a);
  const pb = parseComposerVersion(b);
  if (!pa || !pb) return null;
  return compareComposerVersions(pa, pb);
}

/** Fixed versions listed for this npm package; ordered, preferring the nearest one above the installed version. */
export function pickFixedVersions(installed: string, fixed: string[]): string[] {
  const unique = [...new Set(fixed)];
  unique.sort((a, b) => compareVersionsLoose(a, b) ?? a.localeCompare(b));
  const above = unique.filter((v) => {
    const cmp = compareVersionsLoose(v, installed);
    return cmp !== null && cmp > 0;
  });
  return above.length > 0 ? above : unique;
}

function ghsaOf(id: string, aliases: string[]): string | null {
  if (id.startsWith("GHSA-")) return id;
  return aliases.find((a) => a.startsWith("GHSA-")) ?? null;
}

function cveOf(id: string, aliases: string[]): string | null {
  if (id.startsWith("CVE-")) return id;
  return aliases.find((a) => /^CVE-\d{4}-\d{4,}$/.test(a)) ?? null;
}

function cleanPackages(packages: NpmPackageInput[]): NpmLockPackage[] {
  const map = new Map<string, NpmLockPackage>();
  for (const pkg of packages) {
    if (!pkg || typeof pkg.name !== "string" || typeof pkg.version !== "string") continue;
    const name = pkg.name.trim();
    const version = normalizeNpmVersion(pkg.version);
    if (!isValidNpmPackageName(name) || !version) continue;
    const key = `${name}\u0000${version}`;
    const existing = map.get(key);
    if (existing) {
      if (existing.isDev && pkg.isDev !== true) existing.isDev = false;
      continue;
    }
    map.set(key, { name, version, isDev: pkg.isDev === true });
  }
  return [...map.values()];
}

/** Match installed npm versions against OSV.dev. Never invents advisories, severities or fixed versions. */
export async function auditNpmPackages(packages: NpmPackageInput[]): Promise<NpmAuditResult> {
  if (packages.length > MAX_NPM_API_PACKAGES) {
    throw new RangeError(`Too many packages (max ${MAX_NPM_API_PACKAGES})`);
  }
  const cleaned = cleanPackages(packages);
  const { ids, stale: batchStale } = await queryOsvBatch(cleaned);
  let stale = batchStale;

  const uniqueIds = [...new Set(ids.flat())];
  const toFetch = uniqueIds.slice(0, MAX_DETAIL_FETCHES);
  let detailsIncomplete = uniqueIds.length > toFetch.length;
  const details = new Map<string, OsvVulnDetail>();

  const loaded = await mapWithConcurrency(toFetch, DETAIL_CONCURRENCY, async (id) => {
    try {
      return await loadVulnDetail(id);
    } catch (error) {
      log.error("osv.vuln.failed", { error, id });
      return null;
    }
  });
  for (const item of loaded) {
    if (!item) {
      detailsIncomplete = true;
      continue;
    }
    details.set(item.detail.id, item.detail);
    if (item.stale) stale = true;
  }

  const findings: NpmFinding[] = [];
  cleaned.forEach((pkg, i) => {
    const vulnIds = ids[i] ?? [];
    const ghsaSeen = new Map<string, number>();
    const pkgFindings: NpmFinding[] = [];
    for (const id of vulnIds) {
      const detail = details.get(id);
      if (detail?.withdrawn) continue;
      const aliases = detail?.aliases ?? [];
      const ghsa = ghsaOf(id, aliases);
      const cve = cveOf(id, aliases);
      const fixedForPackage = detail
        ? detail.affected.filter((a) => a.name.toLowerCase() === pkg.name.toLowerCase()).flatMap((a) => a.fixed)
        : [];
      const fixedVersions = pickFixedVersions(pkg.version, fixedForPackage);
      const nearestFix = fixedVersions.find((v) => {
        const cmp = compareVersionsLoose(v, pkg.version);
        return cmp !== null && cmp > 0;
      });
      const finding: NpmFinding = {
        packageName: pkg.name,
        installedVersion: pkg.version,
        isDev: pkg.isDev,
        advisoryId: id,
        title: detail?.summary ?? null,
        osvUrl: `https://osv.dev/vulnerability/${encodeURIComponent(id)}`,
        cve,
        cveUrl: cve ? `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(cve)}` : null,
        ghsaUrl: ghsa ? `https://github.com/advisories/${encodeURIComponent(ghsa)}` : null,
        severity: detail?.severity ?? null,
        fixedVersions,
        updateCommand: nearestFix ? `npm install ${pkg.name}@${nearestFix}` : null,
        detailsMissing: !detail,
      };
      // The same advisory can appear as both a GHSA id and an alias id; keep one row per GHSA.
      if (ghsa && ghsaSeen.has(ghsa)) {
        const existingIndex = ghsaSeen.get(ghsa)!;
        if (!pkgFindings[existingIndex].advisoryId.startsWith("GHSA-") && id.startsWith("GHSA-")) {
          pkgFindings[existingIndex] = finding;
        }
        continue;
      }
      if (ghsa) ghsaSeen.set(ghsa, pkgFindings.length);
      pkgFindings.push(finding);
    }
    findings.push(...pkgFindings);
  });

  findings.sort((a, b) => {
    const sev = severityRank(b.severity) - severityRank(a.severity);
    if (sev !== 0) return sev;
    return a.packageName.localeCompare(b.packageName) || a.advisoryId.localeCompare(b.advisoryId);
  });

  const affectedNames = [...new Set(findings.map((f) => f.packageName))];
  const updateCommands: string[] = [];
  for (const name of affectedNames) {
    const commands = findings.filter((f) => f.packageName === name && f.updateCommand).map((f) => f.updateCommand!);
    // One command per package: the highest fixed version among its findings.
    const best = commands
      .map((c) => c.slice(c.lastIndexOf("@") + 1))
      .sort((a, b) => compareVersionsLoose(b, a) ?? b.localeCompare(a))[0];
    if (best) updateCommands.push(`npm install ${name}@${best}`);
  }

  return {
    checkedAt: new Date().toISOString(),
    packageCount: cleaned.length,
    affectedCount: affectedNames.length,
    advisoryCount: findings.length,
    findings,
    updateCommands,
    stale,
    detailsIncomplete,
    source: "osv",
  };
}

