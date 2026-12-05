import type { Metadata } from "next";
import Link from "next/link";
import { cacheLife } from "next/cache";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { log } from "@/lib/log";
import {
  NODE_SCHEDULE_URL,
  allowsMajor,
  allowsNewerThanMajor,
  extractNodeRange,
  loadNodeSchedule,
  parseNodeRange,
  type Interval,
  type NodeLine,
  type NodeLineState,
} from "@/lib/node-engines";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "package.json engines.node checker",
  description:
    "Paste the engines.node range from package.json (like >=18) and see which official Node.js release lines it allows, and whether any of them are end of life.",
  alternates: { canonical: new URL("/node-engines", SITE_URL).toString() },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type Loaded = { ok: true; lines: NodeLine[]; retrievedAt: string } | { ok: false };

async function load(today: string): Promise<Loaded> {
  "use cache";
  cacheLife("hours");
  try {
    const data = await loadNodeSchedule(today);
    if (data.lines.length === 0) return { ok: false };
    return { ok: true, lines: data.lines, retrievedAt: data.retrievedAt };
  } catch (error) {
    log.error("node_engines_page.failed", { error });
    return { ok: false };
  }
}

const BADGE: Record<NodeLineState, "ok" | "warning" | "danger" | "outline"> = {
  current: "ok",
  "active-lts": "ok",
  maintenance: "warning",
  eol: "danger",
  planned: "outline",
};

const LABEL: Record<NodeLineState, string> = {
  current: "Current",
  "active-lts": "Active LTS",
  maintenance: "Maintenance",
  eol: "End of life",
  planned: "Planned",
};

export default function NodeEnginesPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="mx-auto w-full min-w-0 max-w-4xl px-4 py-10">
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-primary">Node.js</p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight">engines.node range checker</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Many PHP apps ship a JavaScript frontend too. Paste the <code className="text-xs">&quot;node&quot;</code> range from the{" "}
        <code className="text-xs">engines</code> block of your <code className="text-xs">package.json</code>. You will see which
        Node.js release lines it allows, using the official Node.js release schedule, and whether it still allows an end-of-life line.
      </p>
      <Suspense fallback={<Skeleton className="mt-8 h-64 w-full" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Content({ searchParams }: { searchParams: SearchParams }) {
  const query = await searchParams;
  const raw = ((Array.isArray(query.r) ? query.r[0] : query.r) ?? "").slice(0, 300);
  const parsed = raw ? parseNodeRange(raw) : null;
  const today = new Date().toISOString().slice(0, 10);
  const loaded = parsed?.ok ? await load(today) : null;
  return (
    <>
      <Card className="mt-8">
        <CardContent className="p-4">
          <form method="get" action="/node-engines" className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="r">engines.node range</label>
            <input id="r" name="r" defaultValue={raw} placeholder='e.g. >=18 or "node": "^20 || >=22"' maxLength={300}
              className="h-10 w-72 max-w-full rounded-md border border-border bg-background px-3 font-mono text-sm" />
            <button type="submit" className="h-10 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">Check range</button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">
            Supports npm semver syntax: <code>^</code>, <code>~</code>, <code>x</code>/<code>*</code>, <code>&gt;=</code>/<code>&lt;</code>,
            hyphen ranges and <code>||</code>. Partial versions follow npm rules, so <code>&lt;=18</code> allows every 18.x release.
          </p>
        </CardContent>
      </Card>
      {parsed && !parsed.ok && <p className="mt-4 text-sm text-warning" role="status">{parsed.error}</p>}
      {loaded && !loaded.ok && (
        <p className="mt-4 text-muted-foreground" role="alert">The official Node.js release schedule could not be loaded right now. Try again in a few minutes.</p>
      )}
      {parsed?.ok && loaded?.ok && <Result range={extractNodeRange(raw)} intervals={parsed.intervals} lines={loaded.lines} retrievedAt={loaded.retrievedAt} />}
      <p className="mt-8 text-sm text-muted-foreground">
        Checking the PHP side? Use the <Link className="underline" href="/composer/php-constraint">composer.json require.php checker</Link>.
      </p>
    </>
  );
}

function Result({ range, intervals, lines, retrievedAt }: { range: string; intervals: Interval[]; lines: NodeLine[]; retrievedAt: string }) {
  // Show Node.js 14 and newer that have started, plus any older line the range allows.
  const rows = lines
    .filter((l) => l.state !== "planned")
    .map((l) => ({ l, allowed: allowsMajor(intervals, l.major) }))
    .filter((r) => r.allowed || r.l.major >= 14);
  const allowed = rows.filter((r) => r.allowed);
  const eol = allowed.filter((r) => r.l.state === "eol");
  const supported = allowed.filter((r) => r.l.state !== "eol");
  const newest = rows[0]?.l.major;
  const future = newest !== undefined ? allowsNewerThanMajor(intervals, newest) : false;
  const oldestLts = [...rows].reverse().find((r) => r.l.state === "active-lts" || (r.l.state === "maintenance" && r.l.lts));
  return (
    <section aria-labelledby="result" className="mt-8" data-testid="node-engines-result">
      <h2 id="result" className="text-2xl font-semibold tracking-tight">
        <code className="font-mono">{range}</code> allows {allowed.length} of {rows.length} Node.js lines shown
      </h2>
      {allowed.length === 0 ? (
        <p className="mt-3 rounded-md border border-border bg-muted/30 px-3 py-2 text-sm" role="status">This range allows no released Node.js line.</p>
      ) : eol.length > 0 ? (
        <p className="mt-3 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm" role="status">
          <strong>Allows end-of-life Node.js:</strong> {eol.map((r) => r.l.major).join(", ")}. These lines no longer get security releases.
          {oldestLts ? <> Consider raising the floor to <code className="font-mono">&gt;={oldestLts.l.major}</code>.</> : null}
        </p>
      ) : (
        <p className="mt-3 rounded-md border border-border bg-muted/30 px-3 py-2 text-sm" role="status">
          Every allowed line is still supported ({supported.map((r) => r.l.major).join(", ")}).
        </p>
      )}
      {future && <p className="mt-2 text-sm text-muted-foreground">It also allows future Node.js lines newer than {newest}, which are not released or tested yet.</p>}
      <div className="mt-4 overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left">
            <tr><th className="p-3">Line</th><th className="p-3">Allowed?</th><th className="p-3">Status</th><th className="p-3">End of life</th></tr>
          </thead>
          <tbody>
            {rows.map(({ l, allowed: ok }) => (
              <tr key={l.major} className="border-t border-border">
                <td className="p-3 font-mono">Node.js {l.major}{l.codename ? <span className="ml-1 font-sans text-xs text-muted-foreground">({l.codename})</span> : null}</td>
                <td className="p-3">{ok ? <strong>Yes</strong> : <span className="text-muted-foreground">No</span>}</td>
                <td className="p-3"><Badge variant={BADGE[l.state]}>{LABEL[l.state]}</Badge></td>
                <td className="p-3">{l.end}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Release dates from the official <a className="underline" href={NODE_SCHEDULE_URL} target="_blank" rel="noreferrer">Node.js Release schedule</a>, synced {retrievedAt.slice(0, 10)}.
        Odd-numbered lines never become LTS.
      </p>
    </section>
  );
}
