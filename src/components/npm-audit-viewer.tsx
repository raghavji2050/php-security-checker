"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MAX_NPM_AUDIT_BYTES, NPM_SEVERITY_ORDER, parseNpmAudit, type NpmSeverity } from "@/lib/npm-audit";

// Example data only: made-up packages to demo the layout. Not real advisories.
const SAMPLE = JSON.stringify(
  {
    auditReportVersion: 2,
    vulnerabilities: {
      "example-server": {
        name: "example-server",
        severity: "critical",
        isDirect: true,
        via: [{ title: "Example: request smuggling (demo data)", url: null, severity: "critical", cvss: { score: 9.1 }, range: "<5.1.2" }],
        effects: [],
        range: "<5.1.2",
        fixAvailable: { name: "example-server", version: "5.1.2", isSemVerMajor: false },
      },
      "example-glob": {
        name: "example-glob",
        severity: "moderate",
        isDirect: false,
        via: [{ title: "Example: ReDoS in pattern parser (demo data)", url: null, severity: "moderate", range: "<2.0.1" }],
        effects: ["example-cli"],
        range: "<2.0.1",
        fixAvailable: true,
      },
      "example-cli": {
        name: "example-cli",
        severity: "moderate",
        isDirect: true,
        via: ["example-glob"],
        effects: [],
        range: "1.0.0 - 3.2.0",
        fixAvailable: { name: "example-cli", version: "4.0.0", isSemVerMajor: true },
      },
      "example-legacy": {
        name: "example-legacy",
        severity: "high",
        isDirect: false,
        via: [{ title: "Example: prototype pollution (demo data)", url: null, severity: "high", range: "*" }],
        effects: [],
        range: "*",
        fixAvailable: false,
      },
    },
  },
  null,
  2,
);

const VARIANT: Record<NpmSeverity, "danger" | "warning" | "secondary" | "outline"> = {
  critical: "danger",
  high: "danger",
  moderate: "warning",
  low: "secondary",
  info: "outline",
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

export function NpmAuditViewer() {
  const [input, setInput] = useState("");
  const [submitted, setSubmitted] = useState<string | null>(null);
  const result = useMemo(() => (submitted === null ? null : parseNpmAudit(submitted)), [submitted]);
  const report = result?.ok ? result.report : null;
  const allCommands = report?.commands.join("\n") ?? "";

  return (
    <div className="mt-8 grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Paste npm audit JSON</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <p className="text-sm text-muted-foreground">
            In your project (npm 7 or newer), run <code className="font-mono">npm audit --json</code> and paste the output below.
          </p>
          <label htmlFor="npm-audit-json" className="sr-only">npm audit JSON output</label>
          <textarea
            id="npm-audit-json"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            rows={12}
            spellCheck={false}
            placeholder='{"auditReportVersion": 2, "vulnerabilities": { ... }}'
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
            Parsed entirely in your browser (max {MAX_NPM_AUDIT_BYTES / 1024 / 1024} MB). Nothing is uploaded. The example
            uses made-up demo packages, not real advisories.
          </p>
        </CardContent>
      </Card>

      {result && !result.ok && <p role="alert" className="text-sm text-danger">{result.error}</p>}

      {report && (
        <section aria-live="polite" aria-labelledby="npm-audit-result" className="grid gap-4" data-testid="npm-audit-report">
          <h2 id="npm-audit-result" className="text-2xl font-semibold tracking-tight">
            {report.total === 0
              ? "No vulnerable packages in this output"
              : `${report.total} vulnerable package${report.total === 1 ? "" : "s"} (${report.directCount} direct)`}
          </h2>
          <div className="flex flex-wrap gap-2 text-sm">
            {NPM_SEVERITY_ORDER.filter((s) => report.bySeverity[s] > 0).map((s) => (
              <Badge key={s} variant={VARIANT[s]}>{report.bySeverity[s]} {s}</Badge>
            ))}
            {report.breakingCount > 0 && <Badge variant="warning">{report.breakingCount} major-version fix</Badge>}
            {report.noFixCount > 0 && <Badge variant="outline">{report.noFixCount} no fix yet</Badge>}
          </div>

          {report.commands.length > 0 && (
            <Card>
              <CardContent className="grid gap-2 p-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">Fix commands, most severe first</span>
                  <CopyButton text={allCommands} label="Copy all fix commands" />
                </div>
                <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs">{allCommands}</pre>
                {report.breakingCount > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Some fixes are a new major version and may break your app. Read the package changelog and run your tests
                    before deploying.
                  </p>
                )}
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
                      <Badge variant={VARIANT[p.severity]}>{p.severity}</Badge>
                      <Badge variant="outline">{p.isDirect ? "direct" : "transitive"}</Badge>
                      {p.fix.kind === "install" && p.fix.breaking && <Badge variant="warning">major version</Badge>}
                    </div>
                    <p className="text-muted-foreground">
                      Vulnerable range: <code className="font-mono">{p.range}</code>
                      {p.via.length > 0 && (
                        <>
                          {" · "}vulnerable through <code className="font-mono">{p.via.join(", ")}</code>
                        </>
                      )}
                    </p>
                    {p.fix.kind === "none" ? (
                      <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2">
                        No fix is available from npm yet. Check whether a newer parent package drops it, pin a patched version with{" "}
                        <code className="font-mono">overrides</code> in package.json if one exists, or replace the package.
                      </p>
                    ) : (
                      <div className="flex items-center gap-2">
                        <pre className="min-w-0 flex-1 overflow-x-auto rounded-md bg-muted p-2 font-mono text-xs">{p.fix.command}</pre>
                        <CopyButton text={p.fix.command} label={`Copy fix command for ${p.name}`} />
                      </div>
                    )}
                    {p.advisories.length > 0 && (
                      <ul className="grid gap-2">
                        {p.advisories.map((a) => (
                          <li key={`${a.url ?? ""}-${a.title}`} className="rounded-md border border-border p-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant={VARIANT[a.severity]}>{a.severity}</Badge>
                              {a.cvssScore !== null && <Badge variant="outline">CVSS {a.cvssScore.toFixed(1)}</Badge>}
                              <span className="font-medium">{a.title}</span>
                            </div>
                            <p className="mt-1 text-muted-foreground">
                              Affected: <code className="font-mono">{a.range}</code>
                              {a.url && (
                                <>
                                  {" · "}
                                  <a className="text-primary underline" href={a.url} target="_blank" rel="noreferrer nofollow">
                                    {a.ghsa ?? "advisory"}
                                  </a>
                                </>
                              )}
                            </p>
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
            Advisory details come only from your pasted npm output (npm reads them from the GitHub Advisory Database). After
            fixing, run <code className="font-mono">npm audit</code> again to confirm. To see why a package is installed, run{" "}
            <code className="font-mono">npm explain package-name</code>.
          </p>
        </section>
      )}
    </div>
  );
}
