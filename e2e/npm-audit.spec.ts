import { expect, test } from "@playwright/test";

test("npm audit viewer ranks the example output", async ({ page }) => {
  await page.goto("/npm-audit");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("npm audit JSON viewer");
  await page.getByRole("button", { name: "Try example output" }).click();
  const report = page.getByTestId("npm-audit-report");
  await expect(report).toContainText("4 vulnerable packages (2 direct)");
  await expect(report.locator("ol > li").first()).toContainText("example-server");
  await expect(report).toContainText("npm install example-server@5.1.2");
  await expect(report).toContainText("No fix is available from npm yet");
});

test("npm audit viewer shows an error for invalid input", async ({ page }) => {
  await page.goto("/npm-audit");
  await page.getByLabel("npm audit JSON output").fill("{oops");
  await page.getByRole("button", { name: "Build fix list" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "not valid JSON" })).toBeVisible();
});
