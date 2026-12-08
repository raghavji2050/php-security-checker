"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { ComposerAuditResult } from "@/lib/composer-types";

type Yii2Response = {
  version: string;
  releases: {
    latest: { version: string; time: string | null } | null;
    listed: boolean;
    isLatest: boolean;
    newerCount: number;
    releasedAt: string | null;
    source: string;
    retrievedAt: string;
    stale: boolean;
  } | null;
  releaseError: string | null;
  advisories: ComposerAuditResult | null;
  advisoryError: string | null;
  upgradeCommand: string;
  limitation: string;
  error?: string;
};

function day(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : "unknown date";
}

export function Yii2Checker() {
  const [version, setVersion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Yii2Response | null>(null);

  async function checkVersion() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/yii2?v=${encodeURIComponent(version.trim())}`);
      const body = (await response.json()) as Yii2Response;
      if (!response.ok) {
        setResult(null);
        setError(body.error ?? "The check could not be completed.");
      } else {
        setResult(body);
      }
    } catch {
      setError("Could not reach the checker.");
    } finally {
      setLoading(false);
    }
  }

  const findings = result?.advisories?.findings ?? [];
  const releases = result?.releases;

  return (
    <div className="mt-8 space-y-8">
      <Card>
        <CardHeader><CardTitle>Framework version</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <form className="flex flex-col gap-3 sm:flex-row" onSubmit={(event) => { event.preventDefault(); void checkVersion(); }}>
            <label className="flex-1 text-sm">
              <span className="mb-1 block font-medium">yiisoft/yii2 version</span>
              <Input value={version} onChange={(event) => setVersion(event.target.value)} placeholder="2.0.49" />
            </label>
            <Button type="submit" className="sm:self-end" disabled={loading}>{loading ? "Checking…" : "Check Yii2"}</Button>
          </form>
          <p className="text-sm text-muted-foreground">
            Find it with <code className="font-mono">composer show yiisoft/yii2</code>. Four-part versions such as 2.0.12.1 work too.
          </p>
          {loading && <p role="status" className="text-sm text-muted-foreground">Loading Packagist releases and advisories…</p>}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          {result && (
            <div className="space-y-3 text-sm">
              <p>{result.limitation}</p>
              {result.releaseError && <p role="alert">{result.releaseError}</p>}
              {releases && (
                <div className="rounded-md border border-border p-3">
                  <Badge variant={releases.isLatest ? "ok" : releases.listed ? "warning" : "secondary"}>
                    {releases.isLatest ? "latest" : releases.listed ? `${releases.newerCount} newer` : "not listed"}
                  </Badge>
                  <p className="mt-2">
                    {releases.isLatest
                      ? `${result.version} is the newest stable yiisoft/yii2 release on Packagist.`
                      : releases.listed
                        ? `${result.version} was released ${day(releases.releasedAt)}. Packagist lists ${releases.newerCount} newer stable release${releases.newerCount === 1 ? "" : "s"}; the latest is ${releases.latest?.version ?? "unknown"} (${day(releases.latest?.time)}).`
                        : `Packagist does not list ${result.version} as a stable yiisoft/yii2 release. Check the version you typed. The latest is ${releases.latest?.version ?? "unknown"}.`}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    <a className="underline" href={releases.source}>Packagist metadata</a>
                    {releases.stale ? " · stale cache" : ""} · {releases.retrievedAt}
                  </p>
                </div>
              )}
              {result.advisoryError && <p role="alert">{result.advisoryError}</p>}
              {result.advisories && findings.length === 0 && <p>No Packagist advisory matched yiisoft/yii2 {result.version}.</p>}
              {findings.length > 0 && (
                <ul className="space-y-2">
                  {findings.map((finding) => (
                    <li key={finding.advisoryId} className="rounded-md border border-border p-3">
                      <p className="font-medium">{finding.title}</p>
                      <p className="text-muted-foreground">
                        {finding.severity ?? "unrated"} · {finding.affectedVersions}
                        {finding.cve && finding.cveUrl && (
                          <>
                            {" · "}
                            <a className="text-primary underline" href={finding.cveUrl}>{finding.cve}</a>
                          </>
                        )}
                      </p>
                      {finding.suggestedFixedVersions.length > 0 && <p>Fixed from: {finding.suggestedFixedVersions.join(", ")}</p>}
                      {finding.link && <a className="text-primary underline" href={finding.link}>Advisory</a>}
                    </li>
                  ))}
                </ul>
              )}
              {(findings.length > 0 || (releases && !releases.isLatest)) && (
                <pre className="overflow-x-auto rounded-md bg-muted p-2 font-mono text-xs">{result.upgradeCommand}</pre>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
