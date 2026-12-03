import type { Metadata } from "next";
import Link from "next/link";
import { ComposerAuditViewer } from "@/components/composer-audit-viewer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "composer audit JSON viewer and fix list",
  description:
    "Paste composer audit --format=json output to get advisories ranked by severity, abandoned packages, and a copy-paste composer update command per package. Runs in your browser.",
  alternates: { canonical: new URL("/composer/audit", SITE_URL).toString() },
};

export default function ComposerAuditPage() {
  return (
    <main className="mx-auto w-full min-w-0 max-w-4xl px-4 py-10">
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-primary">Composer</p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight">composer audit JSON viewer</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Turn the raw output of <code className="text-xs">composer audit --format=json</code> into a fix list: packages
        ranked by their worst advisory severity, abandoned packages with suggested replacements, and a copy-paste{" "}
        <code className="text-xs">composer update vendor/package --with-dependencies</code> command for each one. To scan
        a <code className="text-xs">composer.lock</code> directly instead, use the <Link className="underline" href="/composer">composer.lock scanner</Link>.
      </p>
      <ComposerAuditViewer />
    </main>
  );
}
