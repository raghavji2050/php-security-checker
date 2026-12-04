// Parser for `npm audit --json` output (npm 7+, auditReportVersion 2). Runs in the
// browser only: the pasted JSON is never sent to a server. Nothing is fetched or
// invented; everything shown comes from the pasted npm output.

export const MAX_NPM_AUDIT_BYTES = 2 * 1024 * 1024;

export type NpmSeverity = "critical" | "high" | "moderate" | "low" | "info" | "unknown";

export const NPM_SEVERITY_ORDER: NpmSeverity[] = ["critical", "high", "moderate", "low", "info", "unknown"];
const RANK: Record<NpmSeverity, number> = { critical: 0, high: 1, moderate: 2, low: 3, info: 4, unknown: 5 };

export type NpmAdvisory = {
  title: string;
  url: string | null;
  ghsa: string | null;
  severity: NpmSeverity;
  range: string;
  cvssScore: number | null;
};

export type NpmFix =
  | { kind: "install"; command: string; name: string; version: string; breaking: boolean }
  | { kind: "audit-fix"; command: string }
  | { kind: "none" };

export type NpmVulnerablePackage = {
  name: string;
  severity: NpmSeverity;
  isDirect: boolean;
  range: string;
  advisories: NpmAdvisory[];
  /** Packages that pull in a vulnerable dependency (npm's string `via` entries). */
  via: string[];
  fix: NpmFix;
};

export type NpmAuditReport = {
  packages: NpmVulnerablePackage[];
  bySeverity: Record<NpmSeverity, number>;
  total: number;
  directCount: number;
  noFixCount: number;
  breakingCount: number;
  /** Commands to run, most severe first, de-duplicated. */
  commands: string[];
};

export type NpmParseResult = { ok: true; report: NpmAuditReport } | { ok: false; error: string };

// npm package names: optional @scope/, lowercase, URL-safe. Anything else is dropped so
// no pasted text can end up inside a shell command.
const PACKAGE_NAME = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const GHSA = /GHSA-[23456789cfghjmpqrvwx]{4}-[23456789cfghjmpqrvwx]{4}-[23456789cfghjmpqrvwx]{4}/;

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function severityOf(value: unknown): NpmSeverity {
  const v = str(value)?.toLowerCase();
  if (v === "critical" || v === "high" || v === "moderate" || v === "low" || v === "info") return v;
  if (v === "medium") return "moderate";
  return "unknown";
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

export function isNpmPackageName(name: string): boolean {
  return name.length <= 214 && PACKAGE_NAME.test(name);
}

function toFix(raw: unknown): NpmFix {
  if (raw === true) return { kind: "audit-fix", command: "npm audit fix" };
  if (raw && typeof raw === "object") {
    const f = raw as Record<string, unknown>;
    const name = str(f.name);
    const version = str(f.version);
    if (name && version && isNpmPackageName(name) && SEMVER.test(version)) {
      return { kind: "install", command: `npm install ${name}@${version}`, name, version, breaking: f.isSemVerMajor === true };
    }
    return { kind: "audit-fix", command: "npm audit fix" };
  }
  return { kind: "none" };
}

function toAdvisory(raw: Record<string, unknown>): NpmAdvisory | null {
  const title = str(raw.title);
  const url = httpLink(raw.url);
  if (!title && !url) return null;
  const cvss = raw.cvss && typeof raw.cvss === "object" ? (raw.cvss as Record<string, unknown>).score : null;
  return {
    title: title ?? "Untitled advisory",
    url,
    ghsa: url?.match(GHSA)?.[0] ?? null,
    severity: severityOf(raw.severity),
    range: str(raw.range) ?? "Not given",
    cvssScore: typeof cvss === "number" && cvss > 0 && cvss <= 10 ? cvss : null,
  };
}

export function parseNpmAudit(input: string): NpmParseResult {
  const text = input.trim();
  if (!text) return { ok: false, error: "Paste the output of npm audit --json." };
  if (new TextEncoder().encode(text).length > MAX_NPM_AUDIT_BYTES) return { ok: false, error: "Output is too large (max 2 MB)." };
  const start = text.indexOf("{");
  if (start < 0) return { ok: false, error: "No JSON found. Run npm audit --json and paste the whole output." };
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start));
  } catch {
    return { ok: false, error: "That is not valid JSON. Paste the full output of npm audit --json." };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, error: "Expected a JSON object with a \"vulnerabilities\" key." };
  }
  const root = data as Record<string, unknown>;
  if (!("vulnerabilities" in root)) {
    if ("advisories" in root && "actions" in root) {
      return { ok: false, error: "This is the old npm 6 audit format. Run npm audit --json with npm 7 or newer." };
    }
    return { ok: false, error: "This does not look like npm audit --json output (no \"vulnerabilities\" key)." };
  }
  const vulns = root.vulnerabilities;
  const packages: NpmVulnerablePackage[] = [];
  if (vulns && typeof vulns === "object" && !Array.isArray(vulns)) {
    for (const [key, value] of Object.entries(vulns as Record<string, unknown>)) {
      if (!value || typeof value !== "object") continue;
      const v = value as Record<string, unknown>;
      const name = str(v.name) ?? key;
      if (!isNpmPackageName(name)) continue;
      const advisories: NpmAdvisory[] = [];
      const via = new Set<string>();
      for (const item of Array.isArray(v.via) ? v.via : []) {
        if (typeof item === "string") {
          if (isNpmPackageName(item) && item !== name) via.add(item);
        } else if (item && typeof item === "object") {
          const advisory = toAdvisory(item as Record<string, unknown>);
          if (advisory && !advisories.some((a) => a.url === advisory.url && a.title === advisory.title)) advisories.push(advisory);
        }
      }
      advisories.sort((a, b) => RANK[a.severity] - RANK[b.severity]);
      packages.push({
        name,
        severity: severityOf(v.severity),
        isDirect: v.isDirect === true,
        range: str(v.range) ?? "Not given",
        advisories,
        via: [...via].sort(),
        fix: toFix(v.fixAvailable),
      });
    }
  }
  packages.sort(
    (a, b) =>
      RANK[a.severity] - RANK[b.severity] ||
      b.advisories.length - a.advisories.length ||
      Number(b.isDirect) - Number(a.isDirect) ||
      a.name.localeCompare(b.name),
  );
  const bySeverity: Record<NpmSeverity, number> = { critical: 0, high: 0, moderate: 0, low: 0, info: 0, unknown: 0 };
  for (const p of packages) bySeverity[p.severity]++;
  const commands: string[] = [];
  for (const p of packages) {
    if (p.fix.kind !== "none" && !commands.includes(p.fix.command)) commands.push(p.fix.command);
  }
  return {
    ok: true,
    report: {
      packages,
      bySeverity,
      total: packages.length,
      directCount: packages.filter((p) => p.isDirect).length,
      noFixCount: packages.filter((p) => p.fix.kind === "none").length,
      breakingCount: packages.filter((p) => p.fix.kind === "install" && p.fix.breaking).length,
      commands,
    },
  };
}
