"use client";

import { useCallback, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { CopyMarkdownButton } from "@/components/copy-markdown-button";
import { Button } from "@/components/ui/button";
import { npmReportMarkdown } from "@/lib/markdown-report";
import { SITE_URL } from "@/lib/site";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  MAX_NPM_LOCK_BYTES,
  parsePackageLock,
  type NpmLockPackage,
  type ParseNpmLockResult,
} from "@/lib/package-lock";
import type { NpmAuditResult, NpmFinding } from "@/lib/osv-npm";

// Small demo lock: lodash 4.17.20 is listed by OSV.dev for several advisories; express 4.18.2 for fewer.
const SAMPLE_LOCK = `{
  "name": "sample-app",
  "version": "1.0.0",
  "lockfileVersion": 3,
  "packages": {
    "": { "name": "sample-app", "version": "1.0.0" },
    "node_modules/lodash": { "version": "4.17.20" },
    "node_modules/express": { "version": "4.18.2" },
    "node_modules/minimatch": { "version": "3.0.4", "dev": true }
  }
}`;

type Parsed = Extract<ParseNpmLockResult, { ok: true }>;

type ScanState =
  | { status: "idle" }
  | { status: "checking"; packageCount: number }
  | { status: "done"; parsed: Parsed; result: NpmAuditResult }
  | { status: "error"; message: string };

function severityVariant(severity: string | null): "danger" | "warning" | "secondary" {
  const s = (severity ?? "").toLowerCase();
  if (s === "critical" || s === "high") return "danger";
  if (s === "medium" || s === "moderate") return "warning";
  return "secondary";
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function FindingCard({ finding }: { finding: NpmFinding }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-md border border-border p-4" data-testid="npm-finding">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={severityVariant(finding.severity)}>{finding.severity ?? "unrated"}</Badge>
        {finding.isDev ? <Badge variant="outline">dev</Badge> : null}
        <span className="font-medium">{finding.packageName}</span>
        <span className="font-mono text-xs text-muted-foreground">{finding.installedVersion}</span>
      </div>
      <p className="mt-2 text-sm">{finding.title ?? `${finding.advisoryId} (details on OSV.dev)`}</p>
      {finding.fixedVersions.length > 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">
          Fixed in: <code>{finding.fixedVersions.join(", ")}</code>
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <a className="text-primary underline" href={finding.osvUrl} target="_blank" rel="noopener noreferrer">
          {finding.advisoryId}
        </a>
        {finding.ghsaUrl && !finding.advisoryId.startsWith("GHSA-") ? (
          <a className="text-primary underline" href={finding.ghsaUrl} target="_blank" rel="noopener noreferrer">
            GitHub advisory
          </a>
        ) : null}
        {finding.cve && finding.cveUrl ? (
          <a className="text-primary underline" href={finding.cveUrl} target="_blank" rel="noopener noreferrer">
            {finding.cve}
          </a>
        ) : null}
        {finding.updateCommand ? (
          <>
            <code className="rounded bg-muted px-2 py-1 text-xs">{finding.updateCommand}</code>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                void copyText(finding.updateCommand!).then((ok) => {
                  if (!ok) return;
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                })
              }
            >
              {copied ? "Copied" : "Copy update"}
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}

export function PackageLockScanner() {
  const [text, setText] = useState("");
  const [state, setState] = useState<ScanState>({ status: "idle" });
  const [fileName, setFileName] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const runScan = useCallback(async (source: string) => {
    const parsed = parsePackageLock(source);
    if (!parsed.ok) {
      setState({ status: "error", message: parsed.message });
      return;
    }

    setState({ status: "checking", packageCount: parsed.packages.length });
    const packages = parsed.packages.map((p: NpmLockPackage) => ({
      name: p.name,
      version: p.version,
      isDev: p.isDev,
    }));

    try {
      const res = await fetch("/api/npm-advisories", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ packages }),
      });
      const body = (await res.json()) as NpmAuditResult & { error?: string; code?: string };
      if (!res.ok) {
        setState({ status: "error", message: body.error || `Check failed (HTTP ${res.status}).` });
        return;
      }
      setState({ status: "done", parsed, result: body });
    } catch {
      setState({ status: "error", message: "Could not reach the advisory API. Check your connection and retry." });
    }
  }, []);

  const onFile = useCallback(
    async (file: File | null) => {
      if (!file) return;
      if (file.size > MAX_NPM_LOCK_BYTES) {
        setState({
          status: "error",
          message: `File is too large (max ${Math.floor(MAX_NPM_LOCK_BYTES / (1024 * 1024))} MB).`,
        });
        return;
      }
      setFileName(file.name);
      const content = await file.text();
      setText(content);
      await runScan(content);
    },
    [runScan],
  );

  const maxMb = Math.floor(MAX_NPM_LOCK_BYTES / (1024 * 1024));

  return (
    <div className="mt-8 grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Paste or upload package-lock.json</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <label htmlFor="package-lock" className="sr-only">
            package-lock.json JSON
          </label>
          <textarea
            id="package-lock"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={12}
            spellCheck={false}
            placeholder='{ "lockfileVersion": 3, "packages": { "node_modules/lodash": { "version": "4.17.20" } } }'
            className="w-full rounded-md border border-border bg-background p-3 font-mono text-sm"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={() => void runScan(text)}
              disabled={!text.trim() || state.status === "checking"}
            >
              {state.status === "checking" ? "Checking advisories…" : "Scan lock file"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => fileRef.current?.click()}
              disabled={state.status === "checking"}
            >
              Upload package-lock.json
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json,text/plain"
              className="hidden"
              onChange={(e) => void onFile(e.target.files?.[0] ?? null)}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setFileName(null);
                setText(SAMPLE_LOCK);
                void runScan(SAMPLE_LOCK);
              }}
              disabled={state.status === "checking"}
            >
              Try a sample
            </Button>
            {fileName ? <span className="text-xs text-muted-foreground">Loaded: {fileName}</span> : null}
          </div>
          <p className="text-xs text-muted-foreground">
            Parsed only in your browser. The lock file is never uploaded — only the package name and version list is sent
            to our server, which checks it against OSV.dev. Nothing is stored. Max {maxMb} MB.
          </p>
        </CardContent>
      </Card>

      {state.status === "error" ? (
        <Card aria-live="polite">
          <CardHeader>
            <CardTitle>Could not scan</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground" data-testid="npm-scan-error">
            {state.message}
          </CardContent>
        </Card>
      ) : null}

      {state.status === "checking" ? (
        <Card aria-busy="true" aria-live="polite">
          <CardContent className="py-6 text-sm text-muted-foreground">
            Checking {state.packageCount} package{state.packageCount === 1 ? "" : "s"} against OSV.dev…
          </CardContent>
        </Card>
      ) : null}

      {state.status === "done" ? (
        <Card aria-live="polite" data-testid="npm-lock-report">
          <CardHeader>
            <CardTitle>
              {state.result.advisoryCount === 0
                ? "No known advisories for these locked versions"
                : `${state.result.affectedCount} affected package${state.result.affectedCount === 1 ? "" : "s"} · ${state.result.advisoryCount} advisor${state.result.advisoryCount === 1 ? "y" : "ies"}`}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm">
            <div className="no-print">
              <CopyMarkdownButton markdown={npmReportMarkdown(state.result, SITE_URL)} />
            </div>
            <p className="text-muted-foreground">
              Checked {state.result.packageCount} package version{state.result.packageCount === 1 ? "" : "s"} (
              {state.parsed.packageCount} prod
              {state.parsed.devPackageCount ? ` + ${state.parsed.devPackageCount} dev` : ""}) against{" "}
              <a className="text-primary underline" href="https://osv.dev/" target="_blank" rel="noopener noreferrer">
                OSV.dev
              </a>
              , which includes the GitHub Advisory Database for npm
              {state.result.stale ? " (cached copy; live OSV.dev was slow or unavailable)" : ""}.
              {state.parsed.skippedCount > 0
                ? ` Skipped ${state.parsed.skippedCount} entr${state.parsed.skippedCount === 1 ? "y" : "ies"} (links, workspaces, or git/file sources without a registry version).`
                : ""}
            </p>
            {state.result.detailsIncomplete ? (
              <p className="text-xs text-muted-foreground">
                Some advisory details could not be loaded, so those rows show only the advisory id and link.
              </p>
            ) : null}

            {state.result.advisoryCount === 0 ? (
              <div className="rounded-md border border-ok/40 bg-ok/10 p-4 text-sm" data-testid="npm-lock-clean">
                This lock looks clean for the advisories OSV.dev currently lists. That is not a full audit — keep npm and
                your dependencies updated.
              </div>
            ) : (
              <>
                {state.result.updateCommands.length > 0 ? (
                  <div className="rounded-md border border-border bg-muted/40 p-3">
                    <p className="mb-2 font-medium">Suggested updates</p>
                    <pre className="overflow-x-auto text-xs leading-relaxed">{state.result.updateCommands.join("\n")}</pre>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="mt-2"
                      onClick={() => void copyText(state.result.updateCommands.join("\n"))}
                    >
                      Copy all commands
                    </Button>
                  </div>
                ) : null}
                <div className="grid gap-3">
                  {state.result.findings.map((finding) => (
                    <FindingCard
                      key={`${finding.packageName}@${finding.installedVersion}:${finding.advisoryId}`}
                      finding={finding}
                    />
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
