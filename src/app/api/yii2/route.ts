import { CORS_HEADERS } from "@/lib/api";
import { log } from "@/lib/log";
import { auditComposerPackages } from "@/lib/packagist-advisories";
import { clientIp, rateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { YII2_PACKAGE, YII2_PACKAGIST_META, loadYii2Releases, normalizeYii2Version, yii2Position } from "@/lib/yii2-releases";

export const maxDuration = 60;

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...CORS_HEADERS, "cache-control": "no-store", ...extra } });
}

/** GET /api/yii2?v=2.0.49 — latest stable release from Packagist plus Packagist advisories for yiisoft/yii2. */
export async function GET(request: Request) {
  const limit = rateLimit(`yii2:${clientIp(request)}`, 15, 5 * 60 * 1000);
  const rl = rateLimitHeaders(limit);
  if (!limit.ok) {
    return json({ error: "Too many Yii2 checks from this address.", code: "rate_limited", status: 429 }, 429, {
      ...rl,
      "retry-after": String(limit.retryAfterSeconds),
    });
  }
  const raw = new URL(request.url).searchParams.get("v") ?? "";
  if (!raw.trim()) return json({ error: "Missing version. Pass ?v=2.0.49.", code: "missing_version", status: 400 }, 400, rl);
  const version = normalizeYii2Version(raw);
  if (!version) {
    return json({ error: "Use a stable version such as 2.0.49 or 2.0.12.1.", code: "invalid_version", status: 400 }, 400, rl);
  }

  const [releaseResult, auditResult] = await Promise.allSettled([
    loadYii2Releases(),
    auditComposerPackages([{ name: YII2_PACKAGE, version }]),
  ]);

  if (releaseResult.status === "rejected" && auditResult.status === "rejected") {
    log.error("api.yii2.failed", { error: releaseResult.reason });
    return json({ error: "Packagist release data and advisories are both unavailable right now.", code: "data_unavailable", status: 503 }, 503, rl);
  }

  const releases = releaseResult.status === "fulfilled" ? releaseResult.value : null;
  const position = releases ? yii2Position(version, releases.releases) : null;

  return json({
    version,
    package: YII2_PACKAGE,
    releases: releases && position
      ? {
          latest: position.latest,
          listed: position.listed,
          isLatest: position.isLatest,
          newerCount: position.newerCount,
          releasedAt: position.releasedAt,
          source: YII2_PACKAGIST_META,
          retrievedAt: releases.retrievedAt,
          stale: releases.stale,
        }
      : null,
    releaseError: releaseResult.status === "rejected" ? "Packagist release metadata could not be loaded." : null,
    advisories: auditResult.status === "fulfilled" ? auditResult.value : null,
    advisoryError: auditResult.status === "rejected" ? "Packagist advisories could not be loaded." : null,
    upgradeCommand: `composer update ${YII2_PACKAGE} --with-dependencies`,
    limitation:
      "This checks the version string you entered against Packagist's published yiisoft/yii2 releases and Packagist security advisories for yiisoft/yii2 only. Extensions (yiisoft/yii2-*) and your own code are not checked, and no support end date is guessed.",
  }, 200, rl);
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
