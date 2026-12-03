// Parser for `composer audit --format=json` output. Runs in the browser only:
// the pasted JSON is never sent to a server. No data is fetched or invented;
// everything shown comes from the pasted Composer output.

export const MAX_AUDIT_BYTES = 1024 * 1024;

export type AuditSeverity = "critical" | "high" | "medium" | "low" | "unknown";

export type AuditAdvisory = {
  advisoryId: string;
  title: string;
  cve: string | null;
  link: string | null;
  affectedVersions: string;
  reportedAt: string | null;
  severity: AuditSeverity;
  ignored: boolean;
  ignoreReason: string | null;
};

export type AuditPackage = {
  name: string;
  advisories: AuditAdvisory[];
  /** Highest severity among non-ignored advisories (or all, if every one is ignored). */
  worst: AuditSeverity;
  abandoned: boolean;
  replacement: string | null;
  command: string;
};

export type AuditReport = {
  packages: AuditPackage[];
  advisoryCount: number;
  ignoredCount: number;
  abandonedCount: number;
  bySeverity: Record<AuditSeverity, number>;
};

export type ParseResult = { ok: true; report: AuditReport } | { ok: false; error: string };

export const SEVERITY_ORDER: AuditSeverity[] = ["critical", "high", "medium", "low", "unknown"];
const RANK: Record<AuditSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3, unknown: 4 };
const PACKAGE_NAME = /^[a-z0-9]([_.-]?[a-z0-9]+)*\/[a-z0-9](([_.]|-{1,2})?[a-z0-9]+)*$/;

function normaliseSeverity(value: unknown): AuditSeverity {
  if (typeof value !== "string") return "unknown";
  const v = value.trim().toLowerCase();
  if (v === "critical" || v === "high" || v === "medium" || v === "low") return v;
  if (v === "moderate") return "medium";
  return "unknown";
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function httpLink(value: unknown): string | null {
  const s = str(value);
  if (!s) return null;
  try {
    const url = new URL(s);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Composer writes `{ "vendor/pkg": [ ... ] }`, but older versions could emit objects keyed by index. */
function listOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") return Object.values(value);
  return [];
}

function toAdvisory(raw: unknown, ignored: boolean): AuditAdvisory | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  const advisoryId = str(a.advisoryId);
  const title = str(a.title);
  if (!advisoryId && !title) return null;
  return {
    advisoryId: advisoryId ?? "unknown",
    title: title ?? "Untitled advisory",
    cve: str(a.cve),
    link: httpLink(a.link),
    affectedVersions: str(a.affectedVersions) ?? "Not given",
    reportedAt: str(a.reportedAt),
    severity: normaliseSeverity(a.severity),
    ignored,
    ignoreReason: ignored ? str(a.ignoreReason) : null,
  };
}

/** Safe shell command: only package names that match Composer's own name pattern are emitted. */
export function updateCommand(name: string): string {
  return `composer update ${name} --with-dependencies`;
}

export function parseComposerAudit(input: string): ParseResult {
  const text = input.trim();
  if (!text) return { ok: false, error: "Paste the output of composer audit --format=json." };
  if (new TextEncoder().encode(text).length > MAX_AUDIT_BYTES) return { ok: false, error: "Output is too large (max 1 MB)." };
  // composer may print warnings before the JSON; start at the first "{".
  const start = text.indexOf("{");
  if (start < 0) return { ok: false, error: "No JSON found. Run composer audit --format=json and paste the whole output." };
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start));
  } catch {
    return { ok: false, error: "That is not valid JSON. Paste the full output of composer audit --format=json." };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, error: "Expected a JSON object with an \"advisories\" key." };
  }
  const root = data as Record<string, unknown>;
  if (!("advisories" in root) && !("abandoned" in root) && !("ignored-advisories" in root)) {
    return { ok: false, error: "This does not look like composer audit output (no \"advisories\" or \"abandoned\" key)." };
  }

  const map = new Map<string, AuditPackage>();
  const pkg = (name: string): AuditPackage | null => {
    const key = name.toLowerCase();
    if (!PACKAGE_NAME.test(key)) return null;
    let entry = map.get(key);
    if (!entry) {
      entry = { name: key, advisories: [], worst: "unknown", abandoned: false, replacement: null, command: updateCommand(key) };
      map.set(key, entry);
    }
    return entry;
  };

  for (const [field, ignored] of [["advisories", false], ["ignored-advisories", true]] as const) {
    const group = root[field];
    if (!group || typeof group !== "object") continue;
    for (const [name, list] of Object.entries(group as Record<string, unknown>)) {
      const entry = pkg(name);
      if (!entry) continue;
      for (const raw of listOf(list)) {
        const advisory = toAdvisory(raw, ignored);
        if (advisory && !entry.advisories.some((x) => x.advisoryId === advisory.advisoryId && advisory.advisoryId !== "unknown")) {
          entry.advisories.push(advisory);
        }
      }
    }
  }

  const abandoned = root.abandoned;
  if (abandoned && typeof abandoned === "object" && !Array.isArray(abandoned)) {
    for (const [name, replacement] of Object.entries(abandoned as Record<string, unknown>)) {
      const entry = pkg(name);
      if (!entry) continue;
      entry.abandoned = true;
      const r = str(replacement);
      entry.replacement = r && PACKAGE_NAME.test(r.toLowerCase()) ? r.toLowerCase() : null;
    }
  }

  const bySeverity: Record<AuditSeverity, number> = { critical: 0, high: 0, medium: 0, low: 0, unknown: 0 };
  let advisoryCount = 0;
  let ignoredCount = 0;
  const packages = [...map.values()].filter((p) => p.advisories.length > 0 || p.abandoned);
  for (const p of packages) {
    p.advisories.sort((a, b) => Number(a.ignored) - Number(b.ignored) || RANK[a.severity] - RANK[b.severity]);
    const active = p.advisories.filter((a) => !a.ignored);
    const pool = active.length ? active : p.advisories;
    p.worst = pool.reduce<AuditSeverity>((w, a) => (RANK[a.severity] < RANK[w] ? a.severity : w), "unknown");
    for (const a of p.advisories) {
      if (a.ignored) ignoredCount++;
      else {
        advisoryCount++;
        bySeverity[a.severity]++;
      }
    }
  }
  const hasActive = (p: AuditPackage) => p.advisories.some((a) => !a.ignored);
  packages.sort(
    (a, b) =>
      Number(hasActive(b)) - Number(hasActive(a)) ||
      RANK[a.worst] - RANK[b.worst] ||
      b.advisories.length - a.advisories.length ||
      a.name.localeCompare(b.name),
  );
  return {
    ok: true,
    report: { packages, advisoryCount, ignoredCount, abandonedCount: packages.filter((p) => p.abandoned).length, bySeverity },
  };
}
