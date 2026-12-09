import type { Metadata } from "next";
import Link from "next/link";
import { CopyMarkdownButton } from "@/components/copy-markdown-button";
import { EnvExposureChecker } from "@/components/env-exposure-checker";
import { FaqSection } from "@/components/faq-section";
import {
  DEBUG_CHECK_COMMANDS,
  ENV_CHECK_COMMAND,
  ENV_CHECK_FAQ,
  ENV_COPY_COMMANDS,
  GIT_CHECK_COMMAND,
  ROTATION_STEPS,
} from "@/lib/env-exposure";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Laravel .env exposure self-check",
  description:
    "Check if your own Laravel site serves .env or runs APP_DEBUG=true, with copy-paste curl and artisan commands and APP_KEY rotation steps from Laravel's docs.",
  alternates: { canonical: new URL("/laravel/env-check", SITE_URL).toString() },
};

const SOURCES = [
  { href: "https://laravel.com/docs/deployment", label: "Laravel deployment docs (document root, debug mode)" },
  { href: "https://laravel.com/docs/configuration", label: "Laravel configuration docs (environment file security, debug mode)" },
  { href: "https://laravel.com/docs/encryption", label: "Laravel encryption docs (key:generate, APP_PREVIOUS_KEYS)" },
];

function CommandBlock({ code, label, testId }: { code: string; label: string; testId: string }) {
  return (
    <div className="mt-3 space-y-2">
      <pre className="overflow-x-auto rounded-lg border bg-muted/40 p-4 text-xs" data-testid={testId}>
        <code>{code}</code>
      </pre>
      <CopyMarkdownButton markdown={code} label={label} testId={`${testId}-copy`} />
    </div>
  );
}

export default function LaravelEnvCheckPage() {
  return (
    <main className="mx-auto w-full min-w-0 max-w-4xl px-4 py-10">
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-primary">Framework</p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight">Laravel .env / APP_DEBUG exposure self-check</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Two common Laravel leaks: the <code>.env</code> file is downloadable from the web, or <code>APP_DEBUG=true</code> is
        left on in production. This guide gives copy-paste commands to test <strong>your own</strong> server and the steps to
        rotate <code>APP_KEY</code> and other secrets afterwards. This site never requests your domain.
      </p>
      <p className="mt-3 max-w-2xl rounded-md border p-3 text-sm text-muted-foreground" data-testid="env-check-scope">
        Only run these checks against a domain or server you own or are authorized to test. Replace{" "}
        <code>YOUR-DOMAIN</code> with that domain.
      </p>

      <h2 className="mt-10 text-2xl font-semibold tracking-tight">1. Is /.env downloadable?</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Run this from your own computer. <code>-i</code> includes the response headers and <code>-w</code> prints the final
        HTTP status.
      </p>
      <CommandBlock code={ENV_CHECK_COMMAND} label="Copy curl command" testId="env-check-command" />
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>
          <strong>HTTP 200 and lines like <code>APP_KEY=</code> or <code>DB_PASSWORD=</code></strong>: the file is public.
          Rotate the secrets (step 4).
        </li>
        <li>
          <strong>HTTP 403 or 404</strong>: this request did not get the file. Still check copies and <code>APP_DEBUG</code>.
        </li>
        <li>
          <strong>HTTP 200 with an HTML page</strong>: read the body. Some servers return a custom page with status 200.
        </li>
      </ul>

      <h3 className="mt-6 text-lg font-semibold">Also check common copies</h3>
      <p className="mt-2 text-sm text-muted-foreground">
        Backups and renamed copies can be left in the same folder. This loop only prints the status code for each file.
      </p>
      <CommandBlock code={ENV_COPY_COMMANDS} label="Copy loop" testId="env-check-copies" />

      <h3 className="mt-6 text-lg font-semibold">Read the result</h3>
      <EnvExposureChecker />

      <h2 className="mt-10 text-2xl font-semibold tracking-tight">2. Is APP_DEBUG on in production?</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Check this on the server over SSH, not from the web. Laravel&apos;s docs say <code>APP_DEBUG</code> should always be{" "}
        <code>false</code> in production, because debug mode can expose sensitive configuration values to end users.
      </p>
      <CommandBlock code={DEBUG_CHECK_COMMANDS} label="Copy debug checks" testId="env-check-debug" />
      <p className="mt-3 text-sm text-muted-foreground">
        Already have the file? The <Link className="underline" href="/laravel">Laravel checker</Link> has an env checklist
        that reads a pasted <code>.env</code> in the browser and flags <code>APP_DEBUG=true</code>.
      </p>

      <h2 className="mt-10 text-2xl font-semibold tracking-tight">3. Fix the cause</h2>
      <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
        <li>
          <strong>Point the document root at <code>public/</code>.</strong> Laravel&apos;s deployment docs: the web server
          should direct all requests to <code>public/index.php</code>, and serving from the project root exposes sensitive
          configuration files to the public internet. On shared hosting where you cannot change the document root, keep the
          Laravel project outside the web-reachable folder.
        </li>
        <li>
          <strong>Set <code>APP_ENV=production</code> and <code>APP_DEBUG=false</code></strong>, then reload config with{" "}
          <code>php artisan config:clear</code> (and <code>php artisan config:cache</code> if your deploy caches it).
        </li>
        <li>
          <strong>Keep <code>.env</code> out of git.</strong> Laravel&apos;s configuration docs say the <code>.env</code> file
          should not be committed to source control, because leaked credentials are a security risk.
          <CommandBlock code={GIT_CHECK_COMMAND} label="Copy git check" testId="env-check-git" />
        </li>
      </ul>

      <h2 className="mt-10 text-2xl font-semibold tracking-tight">4. If .env was public: rotate secrets</h2>
      <ol className="mt-3 list-decimal space-y-3 pl-5 text-sm text-muted-foreground">
        {ROTATION_STEPS.map((step) => (
          <li key={step.title}>
            <strong className="text-foreground">{step.title}.</strong> {step.body}
          </li>
        ))}
      </ol>

      <h2 className="mt-10 text-2xl font-semibold tracking-tight">Sources</h2>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        {SOURCES.map((s) => (
          <li key={s.href}>
            <a className="underline" href={s.href} rel="noopener noreferrer" target="_blank">
              {s.label}
            </a>
          </li>
        ))}
      </ul>

      <div className="mt-10">
        <FaqSection items={ENV_CHECK_FAQ} />
      </div>
    </main>
  );
}
