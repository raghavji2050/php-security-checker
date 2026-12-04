import { describe, expect, it } from "vitest";
import { isNpmPackageName, parseNpmAudit } from "./npm-audit";

// Example data only: made-up packages and advisory URLs shaped like npm audit --json.
const SAMPLE = {
  auditReportVersion: 2,
  vulnerabilities: {
    "example-glob": {
      name: "example-glob",
      severity: "moderate",
      isDirect: false,
      via: [{ source: 1, name: "example-glob", title: "Example ReDoS", url: "https://github.com/advisories/GHSA-aaaa-bbbb-cccc", severity: "moderate", cvss: { score: 5.3 }, range: "<2.0.1" }],
      effects: ["example-cli"],
      range: "<2.0.1",
      fixAvailable: true,
    },
    "example-cli": {
      name: "example-cli",
      severity: "moderate",
      isDirect: true,
      via: ["example-glob"],
      effects: [],
      range: "1.0.0 - 3.2.0",
      fixAvailable: { name: "example-cli", version: "4.0.0", isSemVerMajor: true },
    },
    "@example/server": {
      name: "@example/server",
      severity: "critical",
      isDirect: true,
      via: [{ title: "Example RCE", url: "https://github.com/advisories/GHSA-2222-3333-4444", severity: "critical", cvss: { score: 9.8 }, range: "<5.1.2" }],
      range: "<5.1.2",
      fixAvailable: { name: "@example/server", version: "5.1.2", isSemVerMajor: false },
    },
    "example-old": {
      name: "example-old",
      severity: "high",
      isDirect: false,
      via: [{ title: "Example prototype pollution", url: "https://example.invalid/advisory", severity: "high", range: "*" }],
      range: "*",
      fixAvailable: false,
    },
  },
  metadata: { vulnerabilities: { info: 0, low: 0, moderate: 2, high: 1, critical: 1, total: 4 } },
};

describe("parseNpmAudit", () => {
  it("ranks packages by severity and builds fix commands", () => {
    const result = parseNpmAudit(JSON.stringify(SAMPLE));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { report } = result;
    expect(report.packages.map((p) => p.name)).toEqual(["@example/server", "example-old", "example-glob", "example-cli"]);
    expect(report.total).toBe(4);
    expect(report.bySeverity).toMatchObject({ critical: 1, high: 1, moderate: 2 });
    expect(report.directCount).toBe(2);
    expect(report.noFixCount).toBe(1);
    expect(report.breakingCount).toBe(1);
    expect(report.commands).toEqual(["npm install @example/server@5.1.2", "npm audit fix", "npm install example-cli@4.0.0"]);
    const server = report.packages[0];
    expect(server.advisories[0]).toMatchObject({ ghsa: "GHSA-2222-3333-4444", cvssScore: 9.8 });
    expect(report.packages[3].via).toEqual(["example-glob"]);
    expect(report.packages[1].fix.kind).toBe("none");
  });

  it("accepts leading npm warnings before the JSON", () => {
    const result = parseNpmAudit(`npm warn config something\n${JSON.stringify(SAMPLE)}`);
    expect(result.ok).toBe(true);
  });

  it("handles a clean audit", () => {
    const result = parseNpmAudit(JSON.stringify({ auditReportVersion: 2, vulnerabilities: {}, metadata: {} }));
    expect(result.ok && result.report.total).toBe(0);
  });

  it("rejects bad input with a clear message", () => {
    expect(parseNpmAudit("")).toMatchObject({ ok: false });
    expect(parseNpmAudit("{oops")).toMatchObject({ ok: false, error: expect.stringContaining("not valid JSON") });
    expect(parseNpmAudit("[]")).toMatchObject({ ok: false });
    expect(parseNpmAudit('{"advisories":{},"actions":[]}')).toMatchObject({ ok: false, error: expect.stringContaining("npm 6") });
    expect(parseNpmAudit('{"foo":1}')).toMatchObject({ ok: false, error: expect.stringContaining("vulnerabilities") });
  });

  it("never puts unsafe names or versions into commands", () => {
    const evil = {
      vulnerabilities: {
        "a;rm -rf /": { name: "a;rm -rf /", severity: "high", via: [], fixAvailable: true },
        good: { name: "good", severity: "low", via: [], fixAvailable: { name: "good", version: "1.0.0 && curl x", isSemVerMajor: false } },
        js: { name: "js", severity: "low", via: [{ title: "x", url: "javascript:alert(1)" }], fixAvailable: false },
      },
    };
    const result = parseNpmAudit(JSON.stringify(evil));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.packages.map((p) => p.name)).toEqual(["js", "good"]);
    expect(result.report.commands).toEqual(["npm audit fix"]);
    expect(result.report.packages[0].advisories[0].url).toBeNull();
  });

  it("validates npm package names", () => {
    expect(isNpmPackageName("next")).toBe(true);
    expect(isNpmPackageName("@vercel/og")).toBe(true);
    expect(isNpmPackageName("Bad Name")).toBe(false);
    expect(isNpmPackageName("$(id)")).toBe(false);
  });
});
