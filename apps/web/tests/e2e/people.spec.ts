import { expect, test } from "@playwright/test";

test("employee directory persists changes without granting login access", async ({ page }) => {
  await page.goto("/login"); await page.getByLabel("Email", { exact: true }).fill("admin@example.test"); await page.getByLabel("Password", { exact: true }).fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await expect(page).toHaveURL(/\/pos$/);
  await page.goto("/people"); await page.getByRole("button", { name: "Add employee", exact: true }).click();
  const dialog = page.getByRole("dialog"); const code = `EMP_${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  await dialog.getByLabel("Employee code", { exact: true }).fill(code); await dialog.getByLabel("Full name", { exact: true }).fill("Sample team member");
  await dialog.getByLabel("Job title", { exact: true }).fill("Shop assistant"); await dialog.getByLabel("Joining date", { exact: true }).fill("2026-04-01");
  await dialog.getByRole("button", { name: "Save employee", exact: true }).click(); await expect(dialog).not.toBeVisible();
  await page.getByLabel("Search employees", { exact: true }).fill(code); await page.getByRole("button", { name: "Search", exact: true }).click();
  const row = page.getByRole("row").filter({ has: page.getByRole("cell", { name: code, exact: true }) }); await expect(row).toContainText("Active");
  await row.getByRole("button", { name: `Edit employee ${code}`, exact: true }).click(); await dialog.getByLabel("Active employee", { exact: true }).uncheck();
  await dialog.getByLabel("Job title", { exact: true }).fill("Former assistant"); await dialog.getByRole("button", { name: "Save employee", exact: true }).click(); await expect(dialog).not.toBeVisible();
  await expect(row.getByRole("cell", { name: "Inactive", exact: true })).toBeVisible(); await page.reload();
  await page.getByLabel("Search employees", { exact: true }).fill(code); await page.getByRole("combobox", { name: "Employment status", exact: true }).selectOption("false"); await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(row).toContainText("Former assistant");
  for (const width of [1366, 768, 390]) {
    await page.setViewportSize({ width, height: 900 }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.screenshot({ path: `test-results/people-${width}.png`, fullPage: true });
  }
  await row.getByRole("button", { name: `Edit employee ${code}`, exact: true }).click(); await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy(); await page.screenshot({ path: "test-results/people-editor-mobile.png", fullPage: true });
});
