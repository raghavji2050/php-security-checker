"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MAX_AUDIT_BYTES, SEVERITY_ORDER, parseComposerAudit, type AuditSeverity } from "@/lib/composer-audit";

// Example data only: made-up package advisories to demo the layout. Not real advisories.
const SAMPLE = JSON.stringify(
  {
    advisories: {
      "example/http-client": [
        { advisoryId: "EXAMPLE-1", packageName: "example/http-client", affectedVersions: "<2.4.1", title: "Example: header injection (demo data)", cve: null, link: null, reportedAt: "2026-01-01T00:00:00+00:00", sources: [], severity: "high" },
      ],
      "example/template-engine": [
        { advisoryId: "EXAMPLE-2", packageName: "example/template-engine", affectedVersions: ">=3.0,<3.8.2", title: "Example: sandbox bypass (demo data)", cve: null, link: null, reportedAt: "2026-02-01T00:00:00+00:00", sources: [], severity: "critical" },
        { advisoryId: "EXAMPLE-3", packageName: "example/template-engine", affectedVersions: "<3.5.0", title: "Example: path disclosure (demo data)", cve: null, link: null, reportedAt: "2025-11-01T00:00:00+00:00", sources: [], severity: "low" },
      ],
    },
    abandoned: { "example/old-mailer": "example/new-mailer" },
  },
  null,
  2,
);

const VARIANT: Record<AuditSeverity, "danger" | "warning" | "secondary" | "outline"> = {
  critical: "danger",
  high: "danger",
  medium: "warning",
  low: "secondary",
  unknown: "outline",
};

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

export function ComposerAuditViewer() {
  const [input, setInput] = useState("");
  const [submitted, setSubmitted] = useState<string | null>(null);
  const result = useMemo(() => (submitted === null ? null : parseComposerAudit(submitted)), [submitted]);
  const report = result?.ok ? result.report : null;
  const fixable = report?.packages.filter((p) => p.advisories.some((a) => !a.ignored)) ?? [];
  const allCommands = fixable.map((p) => p.command).join("\n");

  return (
    <div className="mt-8 grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Paste composer audit JSON</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <p className="text-sm text-muted-foreground">
            In your project, run <code className="font-mono">composer audit --format=json</code> and paste the output below.
          </p>
          <label htmlFor="composer-audit-json" className="sr-only">composer audit JSON output</label>
          <textarea
            id="composer-audit-json"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            rows={12}
            spellCheck={false}
            placeholder='{"advisories": {"vendor/package": [ ... ]}, "abandoned": { ... }}'
            className="w-full rounded-md border border-border bg-background p-3 font-mono text-sm"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => setSubmitted(input)} disabled={!input.trim()}>Build fix list</Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setInput(SAMPLE);
                setSubmitted(SAMPLE);
              }}
            >
              Try example output
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Parsed entirely in your browser (max {MAX_AUDIT_BYTES / 1024 / 1024} MB). Nothing is uploaded. The example
            uses made-up demo packages, not real advisories.
          </p>
        </CardContent>
      </Card>

      {result && !result.ok && <p role="alert" className="text-sm text-danger">{result.error}</p>}

      {report && (
        <section aria-live="polite" aria-labelledby="audit-result" className="grid gap-4" data-testid="composer-audit-report">
          <h2 id="audit-result" className="text-2xl font-semibold tracking-tight">
            {report.advisoryCount === 0 && report.abandonedCount === 0
              ? "No advisories or abandoned packages in this output"
              : `${report.advisoryCount} advisor${report.advisoryCount === 1 ? "y" : "ies"} in ${fixable.length} package${fixable.length === 1 ? "" : "s"}`}
          </h2>
          <div className="flex flex-wrap gap-2 text-sm">
            {SEVERITY_ORDER.filter((s) => report.bySeverity[s] > 0).map((s) => (
              <Badge key={s} variant={VARIANT[s]}>{report.bySeverity[s]} {s}</Badge>
            ))}
            {report.abandonedCount > 0 && <Badge variant="outline">{report.abandonedCount} abandoned</Badge>}
            {report.ignoredCount > 0 && <Badge variant="outline">{report.ignoredCount} ignored</Badge>}
          </div>

          {fixable.length > 1 && (
            <Card>
              <CardContent className="grid gap-2 p-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">All update commands, most severe first</span>
                  <CopyButton text={allCommands} label="Copy all update commands" />
                </div>
                <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs">{allCommands}</pre>
              </CardContent>
            </Card>
          )}

          <ol className="grid gap-3">
            {report.packages.map((p, index) => (
              <li key={p.name}>
                <Card>
                  <CardContent className="grid gap-3 p-4 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-muted-foreground">#{index + 1}</span>
                      <span className="font-mono font-medium">{p.name}</span>
                      {p.advisories.length > 0 && <Badge variant={VARIANT[p.worst]}>{p.worst}</Badge>}
                      {p.abandoned && <Badge variant="outline">abandoned</Badge>}
                    </div>
                    {p.advisories.some((a) => !a.ignored) && (
                      <div className="flex items-center gap-2">
                        <pre className="min-w-0 flex-1 overflow-x-auto rounded-md bg-muted p-2 font-mono text-xs">{p.command}</pre>
                        <CopyButton text={p.command} label={`Copy update command for ${p.name}`} />
                      </div>
                    )}
                    {p.abandoned && (
                      <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2">
                        Abandoned on Packagist, so it may never get security fixes.{" "}
                        {p.replacement ? <>Suggested replacement: <code className="font-mono">{p.replacement}</code>.</> : "No replacement is suggested."}
                      </p>
                    )}
                    {p.advisories.length > 0 && (
                      <ul className="grid gap-2">
                        {p.advisories.map((a) => (
                          <li key={`${a.advisoryId}-${a.title}`} className="rounded-md border border-border p-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant={VARIANT[a.severity]}>{a.severity}</Badge>
                              {a.ignored && <Badge variant="outline">ignored</Badge>}
                              <span className="font-medium">{a.title}</span>
                            </div>
                            <p className="mt-1 text-muted-foreground">
                              Affected: <code className="font-mono">{a.affectedVersions}</code>
                              {a.cve && (
                                <>
                                  {" · "}
                                  {/^CVE-\d{4}-\d{4,}$/.test(a.cve) ? (
                                    <a className="text-primary underline" href={`https://nvd.nist.gov/vuln/detail/${a.cve}`} target="_blank" rel="noreferrer">{a.cve}</a>
                                  ) : (
                                    a.cve
                                  )}
                                </>
                              )}
                              {a.reportedAt && <> · reported {a.reportedAt.slice(0, 10)}</>}
                              {a.link && (
                                <>
                                  {" · "}
                                  <a className="text-primary underline" href={a.link} target="_blank" rel="noreferrer nofollow">advisory</a>
                                </>
                              )}
                            </p>
                            {a.ignored && a.ignoreReason && <p className="mt-1 text-xs text-muted-foreground">Ignore reason: {a.ignoreReason}</p>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">
            Advisory details come only from your pasted Composer output (Composer reads them from Packagist and other
            configured sources). After updating, run <code className="font-mono">composer audit</code> again to confirm. If a
            command cannot resolve, check which package requires the old version with{" "}
            <code className="font-mono">composer why-not vendor/package VERSION</code>.
          </p>
        </section>
      )}
    </div>
  );
}
