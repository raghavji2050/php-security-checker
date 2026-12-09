/**
 * Laravel .env / APP_DEBUG exposure self-check.
 *
 * Parses the output of a curl request that the user ran against their OWN site
 * (pasted in the browser, never uploaded) and says whether that response looks
 * like the contents of a Laravel .env file. Static guide content lives here too,
 * so the page, FAQ and tests share one source.
 */

export type ExposureVerdict = "exposed" | "not_served" | "unclear";

export type EnvExposureResult = {
  verdict: ExposureVerdict;
  /** Last HTTP status seen in the pasted output (headers or curl -w), if any. */
  status: number | null;
  /** Names of environment keys found, e.g. APP_KEY. Values are never returned. */
  keys: string[];
  /** Keys that are secrets and should be rotated if the file was public. */
  secretKeys: string[];
  title: string;
  detail: string;
};

const STATUS_LINE = /^HTTP\/(?:\d(?:\.\d)?|2|3)\s+(\d{3})\b/gim;
const CURL_WRITE_OUT = /(?:^|\s)HTTP_STATUS:(\d{3})\b/g;
/** KEY=value at the start of a line, as in a .env file. */
const ENV_LINE = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]{1,63})\s*=/gm;
const LARAVEL_MARKERS = new Set(["APP_KEY", "APP_ENV", "APP_DEBUG", "APP_NAME", "APP_URL", "DB_CONNECTION", "DB_PASSWORD"]);
const SECRET_KEY = /(^APP_KEY$|PASSWORD|PASSWD|SECRET|TOKEN|_KEY$|PRIVATE|DSN|CREDENTIAL)/;
const MAX_INPUT = 200_000;

export function lastHttpStatus(text: string): number | null {
  const found: { index: number; code: number }[] = [];
  for (const m of text.matchAll(STATUS_LINE)) found.push({ index: m.index ?? 0, code: Number(m[1]) });
  for (const m of text.matchAll(CURL_WRITE_OUT)) found.push({ index: m.index ?? 0, code: Number(m[1]) });
  if (found.length === 0) return null;
  found.sort((a, b) => a.index - b.index);
  return found[found.length - 1].code;
}

export function envKeysIn(text: string): string[] {
  const keys: string[] = [];
  for (const m of text.matchAll(ENV_LINE)) {
    if (!keys.includes(m[1])) keys.push(m[1]);
  }
  return keys;
}

export function analyzeEnvExposure(input: string): EnvExposureResult {
  const text = input.slice(0, MAX_INPUT).replace(/\r\n?/g, "\n");
  const status = lastHttpStatus(text);
  const keys = envKeysIn(text);
  const laravelKeys = keys.filter((k) => LARAVEL_MARKERS.has(k));
  const looksLikeEnv = laravelKeys.length >= 2 || keys.includes("APP_KEY");
  const secretKeys = keys.filter((k) => SECRET_KEY.test(k));

  if (looksLikeEnv && (status === null || (status >= 200 && status < 300))) {
    return {
      verdict: "exposed",
      status,
      keys,
      secretKeys,
      title: "Exposed: the response looks like a Laravel .env file",
      detail:
        "Treat every secret in this file as leaked. Rotate APP_KEY, database passwords, mail and payment-provider keys, and any API tokens, then fix the web server so the project root is not public.",
    };
  }

  if (looksLikeEnv) {
    return {
      verdict: "unclear",
      status,
      keys,
      secretKeys,
      title: `Unclear: .env-style lines, but the HTTP status is ${status}`,
      detail:
        "The body contains environment-style lines, yet the status is not a success code. Check that you pasted the full output for the same request, and repeat the check.",
    };
  }

  if (status !== null && status >= 400 && status < 500) {
    return {
      verdict: "not_served",
      status,
      keys,
      secretKeys,
      title: `Not served: HTTP ${status}`,
      detail:
        "This request for /.env did not return a .env file. Also try common copies such as /.env.backup and /.env.save, and check APP_DEBUG on the server itself.",
    };
  }

  return {
    verdict: "unclear",
    status,
    keys,
    secretKeys,
    title: status === null ? "Unclear: no HTTP status found" : `Unclear: HTTP ${status} without .env lines`,
    detail:
      "Paste the output of the curl command below, including the response headers (curl -i) or the HTTP_STATUS line from -w. A 200 response that is an HTML page (for example a custom 404 page) does not prove the file is hidden; look at the body.",
  };
}

export const ENV_CHECK_COMMAND = `curl -sS -i -o /tmp/laravel-env-check.txt -w "HTTP_STATUS:%{http_code}\\n" "https://YOUR-DOMAIN/.env"
head -c 2000 /tmp/laravel-env-check.txt`;

export const ENV_COPY_COMMANDS = `for f in .env .env.backup .env.save .env.old .env.production .env.local; do
  printf "%-18s " "$f"
  curl -sS -o /dev/null -w "HTTP_STATUS:%{http_code}\\n" "https://YOUR-DOMAIN/$f"
done`;

export const DEBUG_CHECK_COMMANDS = `# On your own server, in the Laravel project root
grep -E '^(APP_ENV|APP_DEBUG)=' .env
php artisan about --only=environment
# If you ran php artisan config:cache, the cached value is the one that counts:
php artisan config:show app`;

export const GIT_CHECK_COMMAND = `git ls-files --error-unmatch .env && echo ".env is tracked by git" || echo ".env is not tracked"`;

export const ROTATION_STEPS: { title: string; body: string }[] = [
  {
    title: "Save the old APP_KEY before changing it",
    body: "Copy the current APP_KEY value somewhere safe on the server. Laravel's encryption docs explain that changing the key logs out all sessions and makes data encrypted with the old key unreadable, unless the old key is listed in APP_PREVIOUS_KEYS.",
  },
  {
    title: "Generate a new APP_KEY",
    body: "Run php artisan key:generate on the server. Laravel's docs recommend this command because it uses PHP's secure random bytes generator.",
  },
  {
    title: "Keep the old key only as long as needed",
    body: "Add the old key to APP_PREVIOUS_KEYS (comma-separated list) so existing encrypted data can still be read. If the old key was leaked, plan to re-encrypt that data with the new key and then remove the old key from APP_PREVIOUS_KEYS.",
  },
  {
    title: "Rotate every other secret that was in the file",
    body: "Change database passwords, mail credentials, payment-provider keys (for example Stripe or Razorpay secret keys) and third-party API tokens in each provider's own dashboard, then update .env on the server.",
  },
  {
    title: "Reload the cached config",
    body: "Run php artisan config:clear, and php artisan config:cache again if your deploy uses it, so the new values are the ones Laravel reads.",
  },
];

export const ENV_CHECK_FAQ = [
  {
    question: "How do I check if my Laravel .env file is public?",
    answer:
      "From your own computer, request https://YOUR-DOMAIN/.env with curl -i, replacing YOUR-DOMAIN with a domain you own or are authorized to test. If the response is HTTP 200 and the body contains lines such as APP_KEY= or APP_DEBUG=, the file is public. Paste that output into the checker on this page to read it quickly.",
  },
  {
    question: "Why can visitors download .env?",
    answer:
      "Laravel's deployment docs say the web server should direct all requests to the application's public/index.php and that serving the application from the project root exposes sensitive configuration files to the public internet. If the document root points at the project root instead of public/, files such as .env can be reachable.",
  },
  {
    question: "Should APP_DEBUG be true in production?",
    answer:
      "No. Laravel's configuration and deployment docs say that in production APP_DEBUG should always be false, because debug mode can expose sensitive configuration values to end users.",
  },
  {
    question: "What happens when I rotate APP_KEY?",
    answer:
      "Laravel's encryption docs say that changing the encryption key logs out all authenticated sessions, because cookies are encrypted, and that data encrypted with the previous key can no longer be decrypted unless the old key is listed in APP_PREVIOUS_KEYS.",
  },
];
