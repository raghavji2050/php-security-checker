import { describe, expect, it } from "vitest";
import { parseComposerAudit, updateCommand } from "./composer-audit";

const SAMPLE = JSON.stringify({
  advisories: {
    "guzzlehttp/psr7": [
      { advisoryId: "PKSA-aaa", packageName: "guzzlehttp/psr7", affectedVersions: "<1.9.1", title: "Improper header validation", cve: "CVE-2023-29197", link: "https://example.test/a", reportedAt: "2023-04-17T16:00:00+00:00", sources: [], severity: "medium" },
    ],
    "laravel/framework": {
      "0": { advisoryId: "PKSA-bbb", affectedVersions: "<10.0", title: "Low thing", cve: null, link: null, severity: "low" },
      "1": { advisoryId: "PKSA-ccc", affectedVersions: "<10.1", title: "Critical thing", cve: "CVE-2024-1", link: "javascript:alert(1)", severity: "critical" },
    },
  },
  "ignored-advisories": {
    "symfony/http-kernel": [{ advisoryId: "PKSA-ddd", title: "Ignored one", severity: "high", ignoreReason: "Not used" }],
  },
  abandoned: { "swiftmailer/swiftmailer": "symfony/mailer", "fzaninotto/faker": null },
});

describe("parseComposerAudit", () => {
  it("sorts packages by worst active severity and counts advisories", () => {
    const r = parseComposerAudit(SAMPLE);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const names = r.report.packages.map((p) => p.name);
    expect(names[0]).toBe("laravel/framework");
    expect(names[1]).toBe("guzzlehttp/psr7");
    expect(r.report.advisoryCount).toBe(3);
    expect(r.report.ignoredCount).toBe(1);
    expect(r.report.abandonedCount).toBe(2);
    expect(r.report.bySeverity).toMatchObject({ critical: 1, medium: 1, low: 1, high: 0 });
    expect(r.report.packages[0]?.advisories[0]?.title).toBe("Critical thing");
    expect(r.report.packages[0]?.worst).toBe("critical");
  });

  it("drops non-http links and keeps https ones", () => {
    const r = parseComposerAudit(SAMPLE);
    if (!r.ok) throw new Error("parse failed");
    const laravel = r.report.packages.find((p) => p.name === "laravel/framework");
    expect(laravel?.advisories.every((a) => a.link === null)).toBe(true);
    expect(r.report.packages.find((p) => p.name === "guzzlehttp/psr7")?.advisories[0]?.link).toBe("https://example.test/a");
  });

  it("marks abandoned packages with replacements", () => {
    const r = parseComposerAudit(SAMPLE);
    if (!r.ok) throw new Error("parse failed");
    expect(r.report.packages.find((p) => p.name === "swiftmailer/swiftmailer")).toMatchObject({ abandoned: true, replacement: "symfony/mailer" });
    expect(r.report.packages.find((p) => p.name === "fzaninotto/faker")).toMatchObject({ abandoned: true, replacement: null });
  });

  it("keeps ignored advisories separate with their reason", () => {
    const r = parseComposerAudit(SAMPLE);
    if (!r.ok) throw new Error("parse failed");
    const kernel = r.report.packages.find((p) => p.name === "symfony/http-kernel");
    expect(kernel?.advisories[0]).toMatchObject({ ignored: true, ignoreReason: "Not used", severity: "high" });
  });

  it("tolerates warnings printed before the JSON", () => {
    const r = parseComposerAudit(`Warning: something\n${SAMPLE}`);
    expect(r.ok).toBe(true);
  });

  it("returns an empty report for a clean audit", () => {
    const r = parseComposerAudit('{"advisories": [], "abandoned": []}');
    expect(r).toEqual({ ok: true, report: expect.objectContaining({ packages: [], advisoryCount: 0 }) });
  });

  it("rejects unsafe package names so commands stay copy-paste safe", () => {
    const r = parseComposerAudit(JSON.stringify({ advisories: { "evil/pkg; rm -rf /": [{ advisoryId: "x", title: "t" }] } }));
    if (!r.ok) throw new Error("parse failed");
    expect(r.report.packages).toHaveLength(0);
  });

  it.each([
    ["", /Paste the output/],
    ["not json", /No JSON found/],
    ["{oops", /not valid JSON/],
    ['{"foo": 1}', /does not look like composer audit/],
  ])("rejects bad input %j", (input, message) => {
    const r = parseComposerAudit(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(message);
  });

  it("builds the update command", () => {
    expect(updateCommand("monolog/monolog")).toBe("composer update monolog/monolog --with-dependencies");
  });
});
