import { expect, test } from "@playwright/test";

const widths = [390, 768, 1024, 1366];
const privateRoutes = [
  "/",
  "/items",
  "/pos",
  "/reports",
  "/sales",
  "/stock",
  "/parties",
  "/accounts",
  "/administration",
  "/cash-drawer",
  "/people",
  "/liquor"
];

test("public and shop pages stay inside phone, tablet and desktop viewports", async ({ page }) => {
  test.setTimeout(180000);

  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ["/login", "/register"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.getByRole("main").waitFor();
      const pageWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
      expect(pageWidth, `${route} overflows at ${width}px`).toBeLessThanOrEqual(width);
    }
  }

  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);

  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of privateRoutes) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.getByRole("main").first().waitFor();
      const pageWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
      expect(pageWidth, `${route} overflows at ${width}px`).toBeLessThanOrEqual(width);
    }
  }

  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/pos");
  const currentBill = await page.getByRole("region", { name: "Current bill" }).boundingBox();
  const pastBills = await page.getByRole("heading", { name: "Find a past bill" }).boundingBox();
  expect(currentBill).not.toBeNull();
  expect(pastBills).not.toBeNull();
  expect(pastBills!.x).toBeGreaterThan(currentBill!.x + currentBill!.width - 8);
});
