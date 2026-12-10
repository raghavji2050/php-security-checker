import { expect, test } from "@playwright/test";

// The main checker flow. Live php.net/NVD answers can change or be slow, so the
// tests assert the flow (form, URL, headings, error handling), not CVE counts.
// In CI, NVD_FIXTURE is set so these tests read a local official snapshot instead
// of the live NVD API. The two tests below still get a longer timeout and one
// retry in CI in case another source (php.net) is slow.
const ci = Boolean(process.env.CI);

test("home page loads with the checker form", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Check a PHP version" })).toBeVisible();
  await expect(page.getByLabel("Installed PHP version")).toBeVisible();
  await expect(page.getByRole("button", { name: "Check Security" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeAttached();
});

test("a branch without a patch number shows a validation error", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Installed PHP version").fill("8.3");
  await page.getByRole("button", { name: "Check Security" }).click();
  await expect(page.locator("#version-error")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test.describe("version checks that need NVD data", () => {
  test.describe.configure({
    timeout: ci ? 60_000 : 30_000,
    retries: ci ? 1 : 0,
  });

  test("entering a full version runs the check", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Installed PHP version").fill("8.1.12");
    await page.getByRole("button", { name: "Check Security" }).click();
    await expect(page).toHaveURL(/\?v=8\.1\.12$/);
    // Either a result for this version or the friendly "Unable to verify" panel
    // when an upstream source is down; never a blank page or a crash.
    await expect(
      page.getByText("Security status", { exact: true }).or(page.getByText("Unable to verify right now.")),
    ).toBeVisible({ timeout: ci ? 45_000 : 25_000 });
    await expect(page.getByText("Application error")).toHaveCount(0);
  });

  test("/check/{version} renders the version report page", async ({ page }) => {
    const response = await page.goto("/check/8.1.12");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "PHP 8.1.12 security check" })).toBeVisible();
  });
});

test("an invalid /check value shows the not-found page", async ({ page }) => {
  await page.goto("/check/not-a-version");
  await expect(page.getByText("Page not found").first()).toBeVisible();
});

test("an unknown route returns 404 with the not-found page", async ({ page }) => {
  const response = await page.goto("/this-page-does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page.getByText("Page not found").first()).toBeVisible();
});

test("/php-versions shows the branch risk scorecard", async ({ page }) => {
  const response = await page.goto("/php-versions");
  expect(response?.status()).toBe(200);
  // When php.net data is unreachable the page shows an alert instead; either way, no crash.
  await expect(
    page
      .getByRole("heading", { level: 2, name: "Branch risk scorecard" })
      .or(page.getByText("Official PHP branch data could not be loaded right now."))
      .first(),
  ).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText("Application error")).toHaveCount(0);
});

test("/cve/{id} flags a CVE that CISA lists as exploited in the wild", async ({ page }) => {
  const response = await page.goto("/cve/CVE-2019-11043");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "CVE-2019-11043" })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("kev-callout")).toContainText("Known Exploited Vulnerabilities catalog", { timeout: 25_000 });
});

test("/cve/{id} shows the EPSS exploit probability and related CVEs", async ({ page }) => {
  const response = await page.goto("/cve/CVE-2019-11043");
  expect(response?.status()).toBe(200);
  // Either a real FIRST score or an honest "Unavailable"/"no score" line, never a made-up number.
  await expect(page.getByTestId("epss")).toContainText("FIRST EPSS", { timeout: 25_000 });
  await expect(page.getByRole("heading", { level: 2, name: "Related CVEs" })).toBeVisible();
  await expect(page.getByTestId("related-cves").getByRole("link").first()).toHaveAttribute("href", /^\/cve\/CVE-\d{4}-\d+$/);
});

test("/composer/php-constraint shows which PHP branches a constraint allows", async ({ page }) => {
  await page.goto("/composer/php-constraint");
  await page.getByLabel("PHP constraint").fill("^7.4 || ^8.0");
  await page.getByRole("button", { name: "Check constraint" }).click();
  await expect(page).toHaveURL(/\/composer\/php-constraint\?c=/);
  await expect(
    page.getByTestId("constraint-result").or(page.getByText("Official PHP branch data could not be loaded right now.")).first(),
  ).toBeVisible({ timeout: 25_000 });
  if (await page.getByTestId("constraint-result").count()) {
    await expect(page.getByText("Allows end-of-life PHP:")).toBeVisible();
  }
});

test("version report has a Copy as Markdown button", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/check/8.1.12");
  const button = page.getByTestId("copy-markdown");
  // The report needs live NVD/php.net data; when it is unavailable the page shows an alert instead.
  await expect(button.or(page.locator("main [role=alert]")).first()).toBeVisible({ timeout: 25_000 });
  if (await button.count()) {
    await button.click();
    await expect(button).toContainText("Copied");
    const md = await page.evaluate(() => navigator.clipboard.readText());
    expect(md).toContain("## PHP 8.1.12 security check");
  }
});

test("/symfony/check/{version} offers Markdown and a README badge", async ({ page }) => {
  const response = await page.goto("/symfony/check/7.4.0");
  expect(response?.status()).toBe(200);
  const share = page.getByTestId("symfony-share");
  await expect(share.or(page.locator("main [role=alert]")).first()).toBeVisible({ timeout: 25_000 });
  if (await share.count()) {
    await expect(share.getByRole("button", { name: "Copy badge Markdown" })).toBeVisible();
    await expect(share.getByRole("img")).toHaveAttribute("src", "/api/symfony/badge?v=7.4.0");
  }
});

test("featured PHP2Shell CVE page shows the php.net advisory notes", async ({ page }) => {
  const response = await page.goto("/cve/CVE-2026-109618");
  expect(response?.status()).toBe(200);
  const advisory = page.getByTestId("php-net-advisory");
  await expect(advisory).toContainText("RCE via OOM corruption", { timeout: 25_000 });
  await expect(advisory.getByRole("link", { name: "GHSA-w8hw-w9fx-j79w" })).toHaveAttribute("href", "https://github.com/php/php-src/security/advisories/GHSA-w8hw-w9fx-j79w");
  await page.goto("/cves");
  await expect(page.getByTestId("featured-cves").getByRole("link", { name: "CVE-2026-109619" })).toBeVisible();
});

test("/php-v reads pasted php -v output and links to the check", async ({ page }) => {
  await page.goto("/php-v");
  await page.getByLabel("Output of php -v").fill("PHP 8.1.2-1ubuntu2.20 (cli) (built: Jun 24 2024 15:20:40) (NTS)\nZend Engine v4.1.2");
  await page.getByRole("button", { name: "Read version" }).click();
  const result = page.getByTestId("php-v-result");
  await expect(result).toContainText("PHP 8.1.2");
  await expect(result).toContainText("Ubuntu build");
  await expect(page.getByTestId("php-v-check-link")).toHaveAttribute("href", "/check/8.1.2");
});

test("CVE Atom feeds and the support calendar are served", async ({ page, request }) => {
  const feed = await request.get("/feeds/8.3.xml");
  // 503 only when NVD data is unavailable; never a fake feed.
  expect([200, 503]).toContain(feed.status());
  if (feed.status() === 200) {
    expect(feed.headers()["content-type"]).toContain("application/atom+xml");
    expect(await feed.text()).toContain("<title>PHP 8.3 CVEs (NVD)</title>");
  }
  const ics = await request.get("/php-versions/calendar.ics");
  expect([200, 503]).toContain(ics.status());
  if (ics.status() === 200) {
    expect(ics.headers()["content-type"]).toContain("text/calendar");
    expect(await ics.text()).toContain("BEGIN:VCALENDAR");
  }
  await page.goto("/php-versions");
  await expect(page.getByTestId("subscribe-links").getByRole("link", { name: /calendar/ })).toHaveAttribute("href", "/php-versions/calendar.ics");
});

test("/check/{version} and /php-versions publish FAQPage JSON-LD matching visible questions", async ({ page }) => {
  for (const path of ["/check/8.1.12", "/php-versions"]) {
    await page.goto(path);
    const faq = page.getByTestId("page-faq");
    await expect(faq.or(page.locator("main [role=alert]")).first()).toBeVisible({ timeout: 25_000 });
    if (await faq.count()) {
      const raw = await faq.locator('script[type="application/ld+json"]').textContent();
      const data = JSON.parse(raw ?? "{}");
      expect(data["@type"]).toBe("FAQPage");
      const first = data.mainEntity[0].name as string;
      await expect(faq.getByText(first, { exact: true })).toBeVisible();
    }
  }
});

test("/changes lists releases and security IDs between two patch versions", async ({ page }) => {
  await page.goto("/changes");
  await page.getByLabel("Current version").fill("8.3.20");
  await page.getByLabel("Upgrade to").fill("8.3.26");
  await page.getByRole("button", { name: "Compare" }).click();
  await expect(page).toHaveURL(/\/changes\?from=8\.3\.20&to=8\.3\.26/);
  const result = page.getByTestId("changes-result");
  await expect(result.or(page.locator("main [role=alert]")).first()).toBeVisible({ timeout: 25_000 });
  if (await result.count()) {
    await expect(result.getByRole("heading", { level: 2 })).toContainText("PHP 8.3.20 → 8.3.26: 6 releases");
    await expect(result.getByRole("link", { name: "PHP 8.3.23" })).toHaveAttribute("href", "https://www.php.net/ChangeLog-8.php#8.3.23");
  }
});

test("/audit builds a print-friendly summary from php.ini", async ({ page }) => {
  await page.goto("/audit");
  await expect(page.getByTestId("audit-offers")).toHaveCount(0);
  await page.getByLabel("Server or client name (optional, shown on the report)").fill("demo-server");
  await page.getByLabel("php.ini (optional, read in your browser)").fill("display_errors = On\nexpose_php = On\n");
  await page.getByRole("button", { name: "Build audit summary" }).click();
  const report = page.getByTestId("audit-report");
  await expect(report).toContainText("PHP server audit summary: demo-server");
  await expect(page.getByTestId("audit-level")).toHaveText("Action needed");
  await expect(report).toContainText("display_errors");
  await expect(report).toContainText("Not checked: PHP version, extensions");
  await expect(report.getByRole("button", { name: /Print/ })).toBeVisible();
  const offers = page.getByTestId("audit-offers");
  await expect(offers).toBeVisible();
  await expect(offers.getByRole("link", { name: "Book a 45-minute review" })).toHaveAttribute(
    "href",
    "https://topmate.io/raghavji/2387784",
  );
  await expect(offers.getByRole("link", { name: "Book a Laravel audit" })).toHaveAttribute(
    "href",
    "https://topmate.io/raghavji/2405744",
  );
});

test("/package-lock scans a pasted package-lock.json against mocked OSV results", async ({ page }) => {
  await page.route("**/api/npm-advisories", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        checkedAt: "2026-12-10T00:00:00.000Z",
        packageCount: 2,
        affectedCount: 1,
        advisoryCount: 1,
        findings: [
          {
            packageName: "lodash",
            installedVersion: "4.17.20",
            isDev: false,
            advisoryId: "GHSA-35jh-r3h4-6jhm",
            title: "Command Injection in lodash",
            osvUrl: "https://osv.dev/vulnerability/GHSA-35jh-r3h4-6jhm",
            cve: "CVE-2021-23337",
            cveUrl: "https://nvd.nist.gov/vuln/detail/CVE-2021-23337",
            ghsaUrl: "https://github.com/advisories/GHSA-35jh-r3h4-6jhm",
            severity: "high",
            fixedVersions: ["4.17.21"],
            updateCommand: "npm install lodash@4.17.21",
            detailsMissing: false,
          },
        ],
        updateCommands: ["npm install lodash@4.17.21"],
        stale: false,
        detailsIncomplete: false,
        source: "osv",
      }),
    });
  });

  await page.goto("/package-lock");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("package-lock.json scanner");
  await page.getByLabel("package-lock.json JSON").fill(
    JSON.stringify({
      lockfileVersion: 3,
      packages: { "": { name: "app" }, "node_modules/lodash": { version: "4.17.20" }, "node_modules/express": { version: "4.18.2" } },
    }),
  );
  await page.getByRole("button", { name: "Scan lock file" }).click();
  const report = page.getByTestId("npm-lock-report");
  await expect(report).toContainText("1 affected package · 1 advisory");
  await expect(report.getByTestId("npm-finding")).toContainText("npm install lodash@4.17.21");
  await expect(report.getByRole("link", { name: "CVE-2021-23337" })).toBeVisible();

  await page.getByLabel("package-lock.json JSON").fill('{"packages":[{"name":"a/b","version":"1.0.0"}]}');
  await page.getByRole("button", { name: "Scan lock file" }).click();
  await expect(page.getByTestId("npm-scan-error")).toContainText("composer.lock");
});
