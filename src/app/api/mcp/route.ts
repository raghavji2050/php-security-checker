import { CORS_HEADERS } from "@/lib/api";
import { checkVersion } from "@/lib/check";
import { loadDataset } from "@/lib/dataset";
import { log } from "@/lib/log";
import { handleMcpMessage, type McpDeps } from "@/lib/mcp";
import { clientIp, rateLimit, rateLimitHeaders } from "@/lib/rate-limit";

export const maxDuration = 300;

const MAX_BODY_BYTES = 16 * 1024;

const MCP_HEADERS: Record<string, string> = {
  ...CORS_HEADERS,
  "access-control-allow-headers": "content-type, mcp-protocol-version, mcp-session-id, accept",
  "cache-control": "no-store",
};

const deps: McpDeps = {
  checkVersion: (version) => checkVersion(version),
  findCve: async (id) => {
    const data = await loadDataset();
    return { cve: data.cves.find((c) => c.id === id) ?? null, retrievedAt: data.retrievedAt };
  },
};

function rpcError(code: number, message: string, status: number, extra: Record<string, string> = {}): Response {
  return Response.json({ jsonrpc: "2.0", id: null, error: { code, message } }, { status, headers: { ...MCP_HEADERS, ...extra } });
}

/** Remote MCP endpoint (Streamable HTTP, stateless, JSON responses). */
export async function POST(request: Request) {
  const limit = rateLimit(`mcp:${clientIp(request)}`, 30, 5 * 60 * 1000);
  const rl = rateLimitHeaders(limit);
  if (!limit.ok) return rpcError(-32000, "Too many requests. Try again shortly.", 429, { ...rl, "retry-after": String(limit.retryAfterSeconds) });

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return rpcError(-32600, "Request body too large.", 413, rl);
  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    return rpcError(-32700, "Parse error", 400, rl);
  }
  if (Array.isArray(message)) return rpcError(-32600, "Batch requests are not supported.", 400, rl);

  try {
    const response = await handleMcpMessage(message, deps);
    if (response === null) return new Response(null, { status: 202, headers: { ...MCP_HEADERS, ...rl } });
    return Response.json(response, { status: 200, headers: { ...MCP_HEADERS, ...rl } });
  } catch (error) {
    log.error("api.mcp.failed", { error });
    return rpcError(-32603, "Internal error", 500, rl);
  }
}

/** No server-initiated stream is offered, so GET is not allowed (per the MCP Streamable HTTP spec). */
export function GET() {
  return Response.json(
    { error: "Use POST with a JSON-RPC 2.0 body. This is a stateless MCP endpoint (Streamable HTTP, JSON responses).", code: "method_not_allowed", status: 405 },
    { status: 405, headers: { ...MCP_HEADERS, allow: "POST, OPTIONS" } },
  );
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: MCP_HEADERS });
}
