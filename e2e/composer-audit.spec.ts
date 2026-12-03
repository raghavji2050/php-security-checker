import { expect, test } from "@playwright/test";

test("composer audit viewer ranks the example output", async ({ page }) => {
  await page.goto("/composer/audit");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("composer audit JSON viewer");
  await page.getByRole("button", { name: "Try example output" }).click();
  const report = page.getByTestId("composer-audit-report");
  await expect(report).toContainText("3 advisories in 2 packages");
  await expect(report.locator("li").first()).toContainText("example/template-engine");
  await expect(report).toContainText("composer update example/http-client --with-dependencies");
  await expect(report).toContainText("Suggested replacement: example/new-mailer");
});

test("composer audit viewer shows an error for invalid input", async ({ page }) => {
  await page.goto("/composer/audit");
  await page.getByLabel("composer audit JSON output").fill("{oops");
  await page.getByRole("button", { name: "Build fix list" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "not valid JSON" })).toBeVisible();
});
