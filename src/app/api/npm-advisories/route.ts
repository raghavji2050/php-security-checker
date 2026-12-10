import { CORS_HEADERS } from "@/lib/api";
import { CacheMissError } from "@/lib/cache";
import { auditNpmPackages, MAX_NPM_API_PACKAGES } from "@/lib/osv-npm";
import { isValidNpmPackageName, normalizeNpmVersion } from "@/lib/package-lock";
import { clientIp, rateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { log } from "@/lib/log";

export const maxDuration = 60;

type InputPackage = { name: string; version: string; isDev?: boolean };

function parseBody(raw: unknown): { packages: InputPackage[] } | { error: string; code: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "Send a JSON object with a packages map or list.", code: "invalid_body" };
  }
  const field = (raw as { packages?: unknown }).packages;
  if (field === undefined) {
    return { error: 'Missing packages. Send { "packages": { "lodash": "4.17.20" } }.', code: "missing_packages" };
  }

  const out: InputPackage[] = [];
  if (Array.isArray(field)) {
    for (const item of field) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.name !== "string" || typeof rec.version !== "string") continue;
      out.push({ name: rec.name.trim(), version: rec.version.trim(), isDev: rec.isDev === true });
    }
  } else if (field && typeof field === "object") {
    const rec = field as Record<string, unknown>;
    // A raw package-lock.json passed as "packages" has path keys like "node_modules/x" or "".
    if ("" in rec || Object.keys(rec).some((k) => k.includes("node_modules/"))) {
      return {
        error: "Raw package-lock.json files are not accepted. Send only name@version pairs.",
        code: "raw_lock_not_accepted",
      };
    }
    for (const [name, version] of Object.entries(rec)) {
      if (typeof version !== "string") continue;
      out.push({ name: name.trim(), version: version.trim() });
    }
  } else {
    return { error: "packages must be an object map or an array.", code: "invalid_body" };
  }

  if (out.length === 0) return { error: "No valid packages provided.", code: "missing_packages" };
  if (out.length > MAX_NPM_API_PACKAGES) {
    return { error: `Too many packages (max ${MAX_NPM_API_PACKAGES}).`, code: "too_many_packages" };
  }

  const cleaned = out.filter((p) => isValidNpmPackageName(p.name) && normalizeNpmVersion(p.version) !== null);
  if (cleaned.length === 0) {
    return { error: "No valid npm package names with exact versions in the request.", code: "invalid_packages" };
  }
  return { packages: cleaned };
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...CORS_HEADERS, "cache-control": "no-store", ...extra } });
}

function error(code: string, message: string, status: number, extra: Record<string, string> = {}): Response {
  return json({ error: message, code, status }, status, extra);
}

/**
 * POST /api/npm-advisories
 * Body: { packages: { "lodash": "4.17.20", ... } } or { packages: [{ name, version, isDev? }] }
 * Only name@version pairs are accepted — never a raw package-lock.json.
 */
export async function POST(request: Request) {
  const limit = rateLimit(`npm:${clientIp(request)}`, 10, 5 * 60 * 1000);
  if (!limit.ok) {
    return error("rate_limited", "Too many npm checks from this address. Try again shortly.", 429, {
      ...rateLimitHeaders(limit),
      "retry-after": String(limit.retryAfterSeconds),
    });
  }
  const rl = rateLimitHeaders(limit);

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return error("invalid_body", "Content-Type must be application/json.", 400, rl);
  }
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > 512_000) {
    return error("too_large", "Request body is too large.", 413, rl);
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return error("invalid_body", "Body must be JSON.", 400, rl);
  }

  const parsed = parseBody(raw);
  if ("error" in parsed) return error(parsed.code, parsed.error, 400, rl);

  try {
    const result = await auditNpmPackages(parsed.packages);
    return json(result, 200, rl);
  } catch (err) {
    if (err instanceof CacheMissError || (err instanceof Error && /OSV/i.test(err.message))) {
      return error("data_unavailable", "OSV.dev is unavailable right now. Please retry shortly.", 503, rl);
    }
    log.error("api.npm-advisories.failed", { error: err, packageCount: parsed.packages.length });
    return error("internal_error", "The npm advisory check could not be completed.", 500, rl);
  }
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET() {
  return error(
    "missing_packages",
    "POST a JSON body with packages (name@version map or list). Raw package-lock.json files are not accepted.",
    400,
  );
}
