/**
 * Minimal stateless MCP (Model Context Protocol) server over Streamable HTTP.
 * JSON-RPC 2.0 requests are answered with a single JSON response (no SSE, no sessions).
 * Tools only reuse the checker's existing data (php.net, NVD, GitHub advisories): no new sources.
 */
import { fixRows, isAffected, normalizeCveId, pickRanges } from "@/lib/cve-page";
import { DataUnavailableError } from "@/lib/dataset";
import { SITE_URL } from "@/lib/site";
import type { CheckResult, NormalizedCve } from "@/lib/types";
import { parsePhpVersion } from "@/lib/version";

export const MCP_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;
export const MCP_SERVER_INFO = { name: "php-security-checker", title: "PHP Security Checker", version: "1.0.0" };

/** Upper bound on findings listed per tool result, to keep agent context small. */
export const MAX_FINDINGS = 25;

export type McpDeps = {
  checkVersion: (version: string) => Promise<CheckResult>;
  findCve: (id: string) => Promise<{ cve: NormalizedCve | null; retrievedAt: string | null }>;
};

type JsonRpcId = string | number | null;
type JsonRpcRequest = { jsonrpc: "2.0"; id?: JsonRpcId; method: string; params?: Record<string, unknown> };
export type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: { code: number; message: string } };

export const TOOLS = [
  {
    name: "check_php_version",
    title: "Check a PHP version",
    description:
      "Check one exact PHP release (MAJOR.MINOR.PATCH, e.g. 8.1.12) against known CVEs and php.net support data. Returns support status, security status, CVE counts, the minimum fixed and recommended versions, and the top findings. Version-only: it cannot prove a server is exploitable or safe.",
    inputSchema: {
      type: "object",
      properties: { version: { type: "string", description: "Exact PHP version, e.g. 8.1.12" } },
      required: ["version"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "lookup_php_cve",
    title: "Look up a PHP CVE",
    description:
      "Look up a PHP core CVE by ID (e.g. CVE-2024-4577) from the checker's NVD/php.net data: description, CVSS, affected ranges and fixed versions. Optionally pass a PHP version to get an affected / not affected / unknown answer from the stated ranges only.",
    inputSchema: {
      type: "object",
      properties: {
        cve_id: { type: "string", description: "CVE ID, e.g. CVE-2024-4577" },
        version: { type: "string", description: "Optional exact PHP version to test, e.g. 8.3.7" },
      },
      required: ["cve_id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
] as const;

function ok(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function fail(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function toolText(data: unknown, isError = false) {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }], ...(isError ? { isError: true } : {}) };
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function summarizeCheck(result: CheckResult) {
  return {
    version: result.version,
    support: { branch: result.support.branch, state: result.support.state, label: result.support.label, securitySupportEnd: result.support.securitySupportEnd, latestPatch: result.support.latestPatch },
    securityStatus: result.securityStatus,
    securityStatusLabel: result.securityStatusLabel,
    statusExplanation: result.statusExplanation,
    counts: result.counts,
    minimumFixedVersion: result.minimumFixedVersion,
    recommendedVersion: result.recommendedVersion,
    findings: result.vulnerabilities.slice(0, MAX_FINDINGS).map((f) => ({
      id: f.cveId ?? f.ghsaId ?? f.id,
      verdict: f.verdict,
      severity: f.severity,
      cvssScore: f.cvssScore,
      fixedVersion: f.fixedVersion,
      remoteCodeExecution: Boolean(f.rce),
    })),
    findingsOmitted: Math.max(0, result.vulnerabilities.length - MAX_FINDINGS),
    report: `${SITE_URL}/check/${encodeURIComponent(result.version)}`,
    lastDataUpdate: result.lastDataUpdate,
    stale: result.stale,
    disclaimer: result.disclaimer,
  };
}

export function summarizeCve(cve: NormalizedCve, retrievedAt: string | null, version: string | null) {
  const source = pickRanges(cve);
  const metric = cve.cvssV3OrV2 ?? cve.cvss;
  const answer = version === null ? null : isAffected(source.ranges, version);
  return {
    id: cve.id,
    description: cve.description,
    published: cve.published,
    cvss: metric ? { score: metric.score, severity: metric.severity, version: metric.version, vector: metric.vector } : null,
    rangeSource: source.name,
    fixes: fixRows(source.ranges),
    ...(answer ? { versionCheck: answer } : {}),
    page: `${SITE_URL}/cve/${cve.id}`,
    nvd: `https://nvd.nist.gov/vuln/detail/${cve.id}`,
    dataRetrievedAt: retrievedAt,
  };
}

async function callTool(name: string, args: Record<string, unknown>, deps: McpDeps) {
  if (name === "check_php_version") {
    const raw = str(args.version)?.trim() ?? "";
    const version = raw.length > 32 ? null : parsePhpVersion(raw);
    if (!version) return toolText({ error: "invalid_version", message: "Use MAJOR.MINOR.PATCH, for example 8.1.12." }, true);
    return toolText(summarizeCheck(await deps.checkVersion(version.raw)));
  }
  if (name === "lookup_php_cve") {
    const id = normalizeCveId(str(args.cve_id) ?? "");
    if (!id) return toolText({ error: "invalid_cve_id", message: "Use a CVE ID such as CVE-2024-4577." }, true);
    const version = str(args.version);
    const { cve, retrievedAt } = await deps.findCve(id);
    if (!cve) {
      return toolText({ error: "not_found", message: `${id} is not in the checker's PHP core CVE data (NVD records with a php:php CPE or php.net ranges).` }, true);
    }
    return toolText(summarizeCve(cve, retrievedAt, version));
  }
  return null;
}

/** Handle one JSON-RPC message. Returns null for notifications (no response body). */
export async function handleMcpMessage(message: unknown, deps: McpDeps): Promise<JsonRpcResponse | null> {
  if (!message || typeof message !== "object" || Array.isArray(message)) return fail(null, -32600, "Invalid Request");
  const req = message as Partial<JsonRpcRequest>;
  const hasId = "id" in req && (typeof req.id === "string" || typeof req.id === "number");
  const id: JsonRpcId = hasId ? (req.id as string | number) : null;
  if (req.jsonrpc !== "2.0" || typeof req.method !== "string") return fail(id, -32600, "Invalid Request");
  if (!hasId) return null; // notifications such as notifications/initialized
  const params = req.params && typeof req.params === "object" ? req.params : {};

  switch (req.method) {
    case "initialize": {
      const asked = str(params.protocolVersion);
      const protocolVersion = MCP_PROTOCOL_VERSIONS.find((v) => v === asked) ?? MCP_PROTOCOL_VERSIONS[0];
      return ok(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: MCP_SERVER_INFO,
        instructions:
          "Read-only PHP security data from php.net, NVD and GitHub advisories. Results are version-only and cannot prove a deployment is exploitable or safe.",
      });
    }
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: TOOLS });
    case "tools/call": {
      const name = str(params.name) ?? "";
      const args = params.arguments && typeof params.arguments === "object" ? (params.arguments as Record<string, unknown>) : {};
      try {
        const result = await callTool(name, args, deps);
        return result ? ok(id, result) : fail(id, -32602, `Unknown tool: ${name}`);
      } catch (error) {
        if (error instanceof DataUnavailableError) {
          return ok(id, toolText({ error: "data_unavailable", securityStatus: "unable_to_verify", message: error.message }, true));
        }
        throw error;
      }
    }
    default:
      return fail(id, -32601, `Method not found: ${req.method}`);
  }
}
