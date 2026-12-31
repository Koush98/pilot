import { expect, test } from "@playwright/test";

test("password recovery keeps the link token out of the address bar", async ({ page }) => {
  await page.goto("/forgot-password#token=example-token");
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await expect(page.getByLabel(/^New password/)).toBeVisible();
});
