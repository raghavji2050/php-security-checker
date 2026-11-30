import type { Metadata } from "next";
import Link from "next/link";
import { cacheLife } from "next/cache";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { summarizeBranchRelease, type BranchReleaseSummary } from "@/lib/branch-release";
import { loadBranchCatalog } from "@/lib/dataset";
import { supportLabel } from "@/lib/lifecycle";
import { log } from "@/lib/log";
import { SITE_URL } from "@/lib/site";
import type { SupportState } from "@/lib/types";

const BRANCH = "8.6";

export const metadata: Metadata = {
  title: "PHP 8.6 status and support dates",
  description:
    "Is PHP 8.6 released? Release date, latest 8.6 patch, active and security support end dates, and support gained by upgrading, from official php.net data.",
  alternates: { canonical: new URL("/php-8.6", SITE_URL).toString() },
};

type Loaded =
  | { ok: true; summary: BranchReleaseSummary | null; today: string; retrievedAt: string | null; stale: boolean }
  | { ok: false };

async function load(): Promise<Loaded> {
  "use cache";
  cacheLife("hours");
  try {
    const data = await loadBranchCatalog();
    if (data.branches.length === 0) return { ok: false };
    const today = new Date().toISOString().slice(0, 10);
    return { ok: true, summary: summarizeBranchRelease(data.branches, BRANCH, today), today, retrievedAt: data.retrievedAt, stale: data.stale };
  } catch (error) {
    log.error("php86_page.failed", { error });
    return { ok: false };
  }
}

const BADGE: Record<SupportState, "ok" | "warning" | "danger" | "outline"> = {
  active: "ok",
  security: "warning",
  eol: "danger",
  unknown: "outline",
};

function day(value: string | null): string {
  if (!value) return "Not published";
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

function left(days: number | null): string {
  if (days === null) return "Not published";
  if (days < 0) return `Ended ${Math.abs(days)} days ago`;
  return `${days} days left`;
}

function gained(days: number | null): string {
  if (days === null) return "Not published";
  const years = days / 365.25;
  return `+${days} days (about ${years.toFixed(1)} years)`;
}

export default function Php86Page() {
  return (
    <main className="mx-auto w-full min-w-0 max-w-6xl px-4 py-10">
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-primary">Lifecycle</p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight">PHP 8.6 status</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Is PHP 8.6 out, which patch is current, and how long will it get fixes? Every date on this page comes from the
        official php.net release and support data, refreshed every few hours.
      </p>
      <Suspense
        fallback={
          <div className="mt-8 space-y-3" aria-busy="true">
            <p className="sr-only" role="status">Loading PHP 8.6 data…</p>
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        }
      >
        <Content />
      </Suspense>
    </main>
  );
}

async function Content() {
  const loaded = await load();
  if (!loaded.ok) {
    return (
      <p className="mt-8 text-muted-foreground" role="alert">
        Official PHP branch data could not be loaded right now. The <Link className="underline" href="/versions">versions table</Link>{" "}
        retries live.
      </p>
    );
  }
  const s = loaded.summary;
  if (!s || !s.released) {
    return (
      <p className="mt-8 rounded-md border px-3 py-2" data-testid="php86-status">
        php.net does not list a stable PHP {BRANCH} release yet. Production servers should stay on the{" "}
        <Link className="underline" href="/php-versions">newest supported branch</Link>.
      </p>
    );
  }

  return (
    <div className="mt-8 space-y-8">
      {loaded.stale && (
        <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
          This data is from a stale cache{loaded.retrievedAt ? ` synced ${loaded.retrievedAt}` : ""}. It may not be current.
        </p>
      )}

      <section aria-labelledby="status" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="php86-status">
        <h2 id="status" className="sr-only">PHP {s.branch} status</h2>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">Released</p>
            <p className="mt-1 text-2xl font-semibold">{day(s.initialReleaseDate)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{s.daysSinceRelease} days ago</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">Latest patch</p>
            <p className="mt-1 text-2xl font-semibold">
              <Link className="font-mono underline underline-offset-2" href={`/check/${s.latestPatch}`}>
                {s.latestPatch}
              </Link>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              <Badge variant={BADGE[s.state]}>{supportLabel(s.state)}</Badge>
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">Active support until</p>
            <p className="mt-1 text-2xl font-semibold">{day(s.activeSupportEnd)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{left(s.daysOfActiveSupportLeft)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">Security fixes until</p>
            <p className="mt-1 text-2xl font-semibold">{day(s.securitySupportEnd)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{left(s.daysOfSecuritySupportLeft)}</p>
          </CardContent>
        </Card>
      </section>

      {s.moves.length > 0 && (
        <section aria-labelledby="gain">
          <h2 id="gain" className="text-2xl font-semibold tracking-tight">Support you gain by moving to PHP {s.branch}</h2>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Difference between each branch&apos;s php.net security-support end date and PHP {s.branch}&apos;s. A new
            minor version can still break code, so read the official migration guide and run your tests first.
          </p>
          <Card className="mt-4">
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full min-w-[600px] text-sm">
                <caption className="sr-only">Security support gained by upgrading each branch to PHP {s.branch}</caption>
                <thead className="border-b text-left text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2 font-medium">From</th>
                    <th scope="col" className="px-4 py-2 font-medium">Support</th>
                    <th scope="col" className="px-4 py-2 font-medium">Security fixes until</th>
                    <th scope="col" className="px-4 py-2 font-medium">Gain with {s.branch}</th>
                    <th scope="col" className="px-4 py-2 font-medium">Check latest patch</th>
                  </tr>
                </thead>
                <tbody>
                  {s.moves.map((m) => (
                    <tr key={m.branch} className="border-b last:border-0">
                      <th scope="row" className="px-4 py-2 font-mono font-medium">PHP {m.branch}</th>
                      <td className="px-4 py-2"><Badge variant={BADGE[m.state]}>{supportLabel(m.state)}</Badge></td>
                      <td className="px-4 py-2">{day(m.securitySupportEnd)}</td>
                      <td className="px-4 py-2">{gained(m.extraSecurityDays)}</td>
                      <td className="px-4 py-2">
                        {m.latestPatch ? (
                          <Link className="font-mono underline underline-offset-2" href={`/check/${m.latestPatch}`}>{m.latestPatch}</Link>
                        ) : (
                          <span className="text-muted-foreground">Not provided</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </section>
      )}

      <section aria-labelledby="next">
        <h2 id="next" className="text-2xl font-semibold tracking-tight">Before you upgrade</h2>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
          <li>
            Official migration guide and backward-incompatible changes:{" "}
            <a className="underline" href="https://www.php.net/manual/en/migration86.php" rel="noopener">php.net/manual/en/migration86.php</a>
          </li>
          <li>
            Release announcement: <a className="underline" href="https://www.php.net/releases/8.6/en.php" rel="noopener">php.net/releases/8.6</a>
          </li>
          <li>
            Check your <code>composer.json</code> PHP constraint allows {s.branch} with the{" "}
            <Link className="underline" href="/composer/php-constraint">require.php constraint checker</Link>, and scan
            dependencies with the <Link className="underline" href="/composer">composer.lock scanner</Link>.
          </li>
          <li>
            Compare every branch on the <Link className="underline" href="/php-versions">support timeline</Link>.
          </li>
        </ul>
      </section>
    </div>
  );
}
