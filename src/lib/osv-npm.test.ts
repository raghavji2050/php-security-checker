import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { auditNpmPackages, pickFixedVersions } from "@/lib/osv-npm";

const LODASH_DETAIL = {
  id: "GHSA-test-lodash",
  summary: "Example advisory summary from OSV",
  aliases: ["CVE-2021-23337"],
  database_specific: { severity: "HIGH" },
  affected: [
    {
      package: { name: "lodash", ecosystem: "npm" },
      ranges: [{ type: "SEMVER", events: [{ introduced: "0" }, { fixed: "4.17.21" }] }],
    },
    {
      package: { name: "lodash-rails", ecosystem: "RubyGems" },
      ranges: [{ type: "ECOSYSTEM", events: [{ introduced: "0" }, { fixed: "9.9.9" }] }],
    },
  ],
};

const WITHDRAWN_DETAIL = { id: "GHSA-withdrawn", withdrawn: "2024-01-01T00:00:00Z" };

function mockFetch(batch: unknown, details: Record<string, unknown>) {
  return vi.fn(async (url: string | URL, init?: RequestInit) => {
    const href = String(url);
    if (href.endsWith("/v1/querybatch")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as { queries: unknown[] };
      const res = batch as { results: unknown[] };
      return Response.json({ results: res.results.slice(0, body.queries.length) });
    }
    const id = decodeURIComponent(href.split("/v1/vulns/")[1] ?? "");
    if (details[id]) return Response.json(details[id]);
    return new Response("not found", { status: 404 });
  });
}

describe("auditNpmPackages", () => {
  beforeEach(() => {
    process.env.CACHE_DIR = mkdtempSync(path.join(os.tmpdir(), "osv-npm-test-"));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps OSV batch ids to details with severity, CVE and fixed version for the npm package", async () => {
    vi.stubGlobal(
      "fetch",
      mockFetch(
        { results: [{ vulns: [{ id: "GHSA-test-lodash" }, { id: "GHSA-withdrawn" }] }, {}] },
        { "GHSA-test-lodash": LODASH_DETAIL, "GHSA-withdrawn": WITHDRAWN_DETAIL },
      ),
    );
    const result = await auditNpmPackages([
      { name: "lodash", version: "4.17.20" },
      { name: "left-pad", version: "1.3.0", isDev: true },
    ]);
    expect(result.packageCount).toBe(2);
    expect(result.affectedCount).toBe(1);
    expect(result.advisoryCount).toBe(1);
    expect(result.findings[0]).toMatchObject({
      packageName: "lodash",
      installedVersion: "4.17.20",
      advisoryId: "GHSA-test-lodash",
      severity: "high",
      cve: "CVE-2021-23337",
      fixedVersions: ["4.17.21"],
      updateCommand: "npm install lodash@4.17.21",
    });
    expect(result.updateCommands).toEqual(["npm install lodash@4.17.21"]);
    expect(result.source).toBe("osv");
  });

  it("keeps the advisory id when details cannot be loaded, and marks details incomplete", async () => {
    vi.stubGlobal("fetch", mockFetch({ results: [{ vulns: [{ id: "GHSA-missing-detail" }] }] }, {}));
    const result = await auditNpmPackages([{ name: "lodash", version: "4.17.20" }]);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].detailsMissing).toBe(true);
    expect(result.findings[0].severity).toBeNull();
    expect(result.findings[0].updateCommand).toBeNull();
    expect(result.detailsIncomplete).toBe(true);
  });

  it("ignores invalid names and non-exact versions", async () => {
    const fetchMock = mockFetch({ results: [] }, {});
    vi.stubGlobal("fetch", fetchMock);
    const result = await auditNpmPackages([
      { name: "bad name!", version: "1.0.0" },
      { name: "ok", version: "git+https://example.com/x.git" },
    ]);
    expect(result.packageCount).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("pickFixedVersions", () => {
  it("orders fixed versions and prefers those above the installed version", () => {
    expect(pickFixedVersions("1.2.0", ["2.0.1", "1.2.3"])).toEqual(["1.2.3", "2.0.1"]);
    expect(pickFixedVersions("3.0.0", ["1.2.3", "2.0.1"])).toEqual(["1.2.3", "2.0.1"]);
  });
});
