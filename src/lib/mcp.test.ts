import { describe, expect, it, vi } from "vitest";
import { DataUnavailableError } from "@/lib/dataset";
import { MAX_FINDINGS, handleMcpMessage, type McpDeps } from "@/lib/mcp";
import { parseNvdCve } from "@/lib/nvd-parse";
import type { CheckResult, Finding, NormalizedCve } from "@/lib/types";

// Synthetic fixtures only: made-up IDs and ranges, not real CVE data.
const cve = parseNvdCve({
  cve: {
    id: "CVE-2099-0002",
    published: "2099-03-01T00:00:00.000",
    descriptions: [{ lang: "en", value: "Fake flaw" }],
    metrics: {},
    configurations: [{ nodes: [{ operator: "OR", cpeMatch: [
      { vulnerable: true, criteria: "cpe:2.3:a:php:php:*:*:*:*:*:*:*:*", versionStartIncluding: "8.1.0", versionEndExcluding: "8.1.30" },
    ] }] }],
  },
}) as NormalizedCve;

const finding = (n: number) => ({ id: `CVE-2099-${1000 + n}`, cveId: `CVE-2099-${1000 + n}`, ghsaId: null, verdict: "confirmed", severity: "HIGH", cvssScore: 7.5, fixedVersion: "8.1.30", rce: null }) as unknown as Finding;

const fakeResult = {
  version: "8.1.12",
  support: { branch: "8.1", state: "eol", label: "End of life", securitySupportEnd: "2099-01-01", latestPatch: "8.1.30", activeSupportEnd: null, initialReleaseDate: null },
  securityStatus: "vulnerable",
  securityStatusLabel: "Vulnerable",
  statusExplanation: "fake",
  vulnerabilities: Array.from({ length: MAX_FINDINGS + 2 }, (_, i) => finding(i)),
  counts: { total: 27 },
  minimumFixedVersion: "8.1.30",
  recommendedVersion: "8.3.99",
  lastDataUpdate: null,
  stale: false,
  disclaimer: "fake disclaimer",
} as unknown as CheckResult;

const deps: McpDeps = {
  checkVersion: vi.fn(async () => fakeResult),
  findCve: async (id) => ({ cve: id === cve.id ? cve : null, retrievedAt: "2099-03-02T00:00:00.000Z" }),
};

const rpc = (method: string, params?: Record<string, unknown>, id: number | null = 1) =>
  handleMcpMessage({ jsonrpc: "2.0", ...(id === null ? {} : { id }), method, ...(params ? { params } : {}) }, deps);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const textOf = (res: any) => JSON.parse(res.result.content[0].text);

describe("MCP handshake", () => {
  it("negotiates a supported protocol version and falls back to the latest", async () => {
    expect(await rpc("initialize", { protocolVersion: "2025-03-26" })).toMatchObject({ result: { protocolVersion: "2025-03-26", capabilities: { tools: {} } } });
    expect(await rpc("initialize", { protocolVersion: "1999-01-01" })).toMatchObject({ result: { protocolVersion: "2025-06-18" } });
  });
  it("returns no response for notifications", async () => {
    expect(await rpc("notifications/initialized", undefined, null)).toBeNull();
  });
  it("lists the two read-only tools", async () => {
    const res = (await rpc("tools/list")) as { result: { tools: { name: string }[] } };
    expect(res.result.tools.map((t) => t.name)).toEqual(["check_php_version", "lookup_php_cve"]);
  });
  it("rejects bad requests and unknown methods", async () => {
    expect(await handleMcpMessage("nope", deps)).toMatchObject({ error: { code: -32600 } });
    expect(await rpc("resources/list")).toMatchObject({ error: { code: -32601 } });
    expect(await rpc("tools/call", { name: "rm_rf" })).toMatchObject({ error: { code: -32602 } });
  });
});

describe("check_php_version", () => {
  it("summarises the report and caps findings", async () => {
    const data = textOf(await rpc("tools/call", { name: "check_php_version", arguments: { version: "8.1.12" } }));
    expect(data.securityStatus).toBe("vulnerable");
    expect(data.findings).toHaveLength(MAX_FINDINGS);
    expect(data.findingsOmitted).toBe(2);
    expect(data.report).toMatch(/\/check\/8\.1\.12$/);
  });
  it("flags invalid versions as a tool error without calling the checker", async () => {
    const res = await rpc("tools/call", { name: "check_php_version", arguments: { version: "8.1" } });
    expect(res).toMatchObject({ result: { isError: true } });
  });
  it("reports data outages as unable_to_verify", async () => {
    const down: McpDeps = { ...deps, checkVersion: async () => { throw new DataUnavailableError("upstream down"); } };
    const res = await handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "check_php_version", arguments: { version: "8.1.12" } } }, down);
    expect(textOf(res).securityStatus).toBe("unable_to_verify");
  });
});

describe("lookup_php_cve", () => {
  it("returns fix rows and a version answer from the stated ranges", async () => {
    const data = textOf(await rpc("tools/call", { name: "lookup_php_cve", arguments: { cve_id: "cve-2099-0002", version: "8.1.12" } }));
    expect(data.id).toBe("CVE-2099-0002");
    expect(data.fixes[0]).toMatchObject({ branch: "8.1", fixed: "8.1.30" });
    expect(data.versionCheck).toEqual({ kind: "affected", version: "8.1.12", fixed: "8.1.30" });
  });
  it("handles unknown and malformed IDs", async () => {
    expect(await rpc("tools/call", { name: "lookup_php_cve", arguments: { cve_id: "CVE-2099-9999" } })).toMatchObject({ result: { isError: true } });
    expect(await rpc("tools/call", { name: "lookup_php_cve", arguments: { cve_id: "<x>" } })).toMatchObject({ result: { isError: true } });
  });
});

describe("POST /api/mcp route", () => {
  it("rejects GET, bad JSON and batches", async () => {
    const { GET, POST } = await import("@/app/api/mcp/route");
    expect(GET().status).toBe(405);
    const post = (body: string) => POST(new Request("https://example.test/api/mcp", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.20" }, body }));
    expect((await post("{")).status).toBe(400);
    expect((await post("[]")).status).toBe(400);
    const listed = await post(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
    expect(listed.status).toBe(200);
    expect((await post(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }))).status).toBe(202);
  });
});
