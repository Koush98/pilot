import { expect, test } from "@playwright/test";

test("new shop sees mobile plan choices and can start setup without payment", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/register");
  await page.getByLabel("Owner name").fill("Test owner");
  await page.getByLabel("Shop name").fill("Test shop");
  await page.getByLabel("Email").fill(`onboarding-${Date.now()}@example.test`);
  await page.getByLabel("GST state code").fill("19");
  await page.locator('input[name="password"]').fill("safe-test-password-123");
  await page.getByRole("button", { name: "Create shop account" }).click();
  const welcome = page.getByRole("dialog", { name: /Let’s get Test shop ready/ });
  await expect(welcome).toBeVisible();
  await expect(welcome.getByText("₹299", { exact: true })).toBeVisible();
  await expect(welcome.getByText("₹2,999", { exact: true })).toBeVisible();
  await welcome.getByLabel(/Monthly/).check();
  await welcome.getByRole("button", { name: /Continue to setup/ }).click();
  await expect(page.getByRole("heading", { name: /Set up your shop/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Open billing/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
