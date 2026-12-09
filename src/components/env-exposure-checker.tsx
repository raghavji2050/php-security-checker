"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { analyzeEnvExposure, type EnvExposureResult } from "@/lib/env-exposure";

const SAMPLE_EXPOSED = `HTTP/2 200
content-type: text/plain
HTTP_STATUS:200

APP_NAME=Laravel
APP_ENV=production
APP_KEY=base64:REDACTED
APP_DEBUG=true
DB_PASSWORD=REDACTED`;

const SAMPLE_BLOCKED = `HTTP/2 403
content-type: text/html
HTTP_STATUS:403`;

function variantFor(verdict: EnvExposureResult["verdict"]): "danger" | "ok" | "warning" {
  if (verdict === "exposed") return "danger";
  if (verdict === "not_served") return "ok";
  return "warning";
}

/** Reads pasted curl output locally. Nothing is uploaded. */
export function EnvExposureChecker() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<EnvExposureResult | null>(null);

  return (
    <Card className="mt-4">
      <CardContent className="space-y-3 p-4 md:p-6">
        <label className="block text-sm font-medium" htmlFor="env-check-text">
          Output of the <code>curl</code> check against your own site
        </label>
        <textarea
          id="env-check-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          spellCheck={false}
          placeholder={"HTTP/2 404\n...\nHTTP_STATUS:404"}
          className="w-full rounded-md border bg-background p-3 font-mono text-xs"
          data-testid="env-check-input"
        />
        <p className="text-xs text-muted-foreground">
          Parsed in your browser only; nothing is uploaded. Still, replace real secret values with REDACTED before pasting.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => setResult(analyzeEnvExposure(text))} data-testid="env-check-run">
            Read the response
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setText(SAMPLE_EXPOSED);
              setResult(analyzeEnvExposure(SAMPLE_EXPOSED));
            }}
          >
            Example: exposed
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setText(SAMPLE_BLOCKED);
              setResult(analyzeEnvExposure(SAMPLE_BLOCKED));
            }}
          >
            Example: blocked
          </Button>
        </div>
        {result ? (
          <div className="rounded-md border p-4" data-testid="env-check-result" data-verdict={result.verdict} role="status">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={variantFor(result.verdict)}>
                {result.verdict === "exposed" ? "Exposed" : result.verdict === "not_served" ? "Not served" : "Unclear"}
              </Badge>
              <p className="font-medium">{result.title}</p>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">{result.detail}</p>
            {result.keys.length > 0 ? (
              <p className="mt-2 text-sm">
                Environment keys found (names only):{" "}
                <span className="font-mono text-xs">{result.keys.join(", ")}</span>
              </p>
            ) : null}
            {result.verdict === "exposed" && result.secretKeys.length > 0 ? (
              <p className="mt-1 text-sm">
                Rotate these if they held real values:{" "}
                <span className="font-mono text-xs">{result.secretKeys.join(", ")}</span>
              </p>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
