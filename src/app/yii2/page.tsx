import type { Metadata } from "next";
import { Yii2Checker } from "@/components/yii2-checker";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Yii2 version checker",
  description:
    "Check a yiisoft/yii2 version against Packagist's published releases and security advisories, with the exact composer update command.",
  alternates: { canonical: new URL("/yii2", SITE_URL).toString() },
};

export default function Yii2Page() {
  return (
    <main className="mx-auto w-full min-w-0 max-w-6xl px-4 py-10">
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-primary">Framework</p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight">Yii2 checker</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Enter the yiisoft/yii2 version from your composer.lock. Releases and advisories are read from Packagist. Nothing
        is fetched from your server.
      </p>
      <Yii2Checker />
    </main>
  );
}
