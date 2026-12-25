import { expect, test } from "@playwright/test";

test("people page has been removed from the web app", async ({ page }) => {
  const response = await page.goto("/people");
  expect(response?.status()).toBe(404);
});
