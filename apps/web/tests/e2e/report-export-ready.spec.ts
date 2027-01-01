import { expect, test } from "@playwright/test";

test("report export waits for the signed-in client to be ready", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Username or email").fill("admin@example.test");
  await page.getByLabel("Password").fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/pos$/);
  let releaseValidation!: () => void;
  const validationGate = new Promise<void>(resolve => { releaseValidation = resolve; });
  await page.route("**/api/v1/auth/me", async route => { await validationGate; await route.continue(); }, { times: 1 });
  await page.goto("/reports/sales");
  const exportButton = page.getByRole("button", { name: "Export CSV", exact: true });
  await expect(exportButton).toBeDisabled();
  releaseValidation();
  await expect(exportButton).toBeEnabled();
  const download = page.waitForEvent("download");
  await exportButton.click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);
});
