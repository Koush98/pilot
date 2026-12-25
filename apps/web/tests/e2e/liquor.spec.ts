import { expect, test } from "@playwright/test";

test("liquor page has been removed from the web app", async ({ page }) => {
  const response = await page.goto("/liquor");
  expect(response?.status()).toBe(404);
});
