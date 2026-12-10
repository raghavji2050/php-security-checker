import type { Metadata } from "next";
import Link from "next/link";
import { PackageLockScanner } from "@/components/package-lock-scanner";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "package-lock.json scanner",
  description:
    "Paste or upload a package-lock.json to check locked npm versions against OSV.dev advisories. The file stays in your browser; only name@version is checked.",
  alternates: { canonical: new URL("/package-lock", SITE_URL).toString() },
};

export default function PackageLockPage() {
  return (
    <main className="mx-auto w-full min-w-0 max-w-6xl px-4 py-10">
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-primary">npm</p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight">package-lock.json scanner</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Check the npm packages locked in your project against{" "}
        <a className="underline" href="https://osv.dev/" target="_blank" rel="noopener noreferrer">
          OSV.dev
        </a>
        , the open vulnerability database that includes GitHub Security Advisories. Parsing happens in your browser; we
        never store the file and never run anything. Results show affected packages, advisory and CVE links, severity
        when OSV lists it, fixed versions, and copy-paste <code className="text-xs">npm install</code> commands.
      </p>
      <p className="mt-3 text-sm">
        PHP project with a <code className="text-xs">composer.lock</code>? Use the{" "}
        <Link className="underline" href="/composer">
          composer.lock scanner
        </Link>
        .
      </p>
      <PackageLockScanner />
    </main>
  );
}
