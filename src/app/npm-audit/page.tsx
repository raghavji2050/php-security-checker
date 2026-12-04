import type { Metadata } from "next";
import Link from "next/link";
import { NpmAuditViewer } from "@/components/npm-audit-viewer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "npm audit JSON viewer and fix list",
  description:
    "Paste npm audit --json output to get vulnerable packages ranked by severity, direct vs transitive, and copy-paste npm install fix commands. Runs in your browser.",
  alternates: { canonical: new URL("/npm-audit", SITE_URL).toString() },
};

export default function NpmAuditPage() {
  return (
    <main className="mx-auto w-full min-w-0 max-w-4xl px-4 py-10">
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-primary">JavaScript</p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight">npm audit JSON viewer</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Many PHP apps ship a JavaScript frontend (Laravel with Vite, Next.js or React). Turn the raw output of{" "}
        <code className="text-xs">npm audit --json</code> into a fix list: packages ranked by severity, direct vs
        transitive, fixes that need a major version, and a copy-paste <code className="text-xs">npm install package@version</code>{" "}
        or <code className="text-xs">npm audit fix</code> command for each one. For PHP dependencies, use the{" "}
        <Link className="underline" href="/composer">composer.lock scanner</Link>.
      </p>
      <NpmAuditViewer />
    </main>
  );
}
