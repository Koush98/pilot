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
  test.setTimeout(120000);

  for (const route of ["/login", "/register"]) {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await page.getByRole("main").waitFor();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const pageWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
      expect(pageWidth, `${route} overflows at ${width}px`).toBeLessThanOrEqual(width);
    }
  }

  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/pos$/);

  for (const route of privateRoutes) {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await page.getByRole("main").first().waitFor();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const pageWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
      expect(pageWidth, `${route} overflows at ${width}px`).toBeLessThanOrEqual(width);
      if (route === "/reports") {
        const sizes = await page.getByRole("navigation", { name: "Report type" }).getByRole("button").evaluateAll(buttons => buttons.map(button => ({ width: button.getBoundingClientRect().width, height: button.getBoundingClientRect().height })));
        expect(sizes).toHaveLength(7);
        for (const size of sizes) {
          expect(Math.abs(size.width - sizes[0].width)).toBeLessThan(1);
          expect(Math.abs(size.height - sizes[0].height)).toBeLessThan(1);
        }
      }
    }
  }

  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/pos");
  const itemSearch = await page.getByRole("region", { name: "Find items" }).boundingBox();
  const liveBill = await page.getByRole("region", { name: "Live bill preview" }).boundingBox();
  expect(itemSearch).not.toBeNull();
  expect(liveBill).not.toBeNull();
  expect(liveBill!.x).toBeGreaterThan(itemSearch!.x + itemSearch!.width - 8);
  const filters = await page.getByRole("group", { name: "Filter items by category or stock" }).boundingBox();
  const searchField = await page.getByLabel("Scan barcode or search product").boundingBox();
  expect(filters!.y).toBeGreaterThan(searchField!.y);
  const checkoutFooter = await page.locator("#bill-payment-area").evaluate(element => ({ height: element.getBoundingClientRect().height, items: Array.from(element.querySelectorAll(".bill-total, .payment-panel, .payment-row, .bill-actions, .summary-row, .bill-tax-details")).map(child => ({ className: child.className, text: child.textContent?.trim().slice(0, 50), height: child.getBoundingClientRect().height })) }));
  expect(checkoutFooter.height, `desktop checkout footer should stay compact: ${JSON.stringify(checkoutFooter.items)}`).toBeLessThan(320);
  await expect(page.getByText("Find a past bill", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Held bills", { exact: true })).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileBillButton = page.getByRole("button", { name: /View bill/ });
  await expect(mobileBillButton).toBeVisible();
  await expect(page.getByRole("region", { name: "Live bill preview" })).toBeHidden();
  await mobileBillButton.click();
  await expect(page.getByRole("region", { name: "Live bill preview" })).toBeVisible();
  const mobileCheckoutFooter = await page.locator("#bill-payment-area").boundingBox();
  expect(mobileCheckoutFooter!.height, "mobile checkout footer should fit within the mobile review screen").toBeLessThan(440);
  await page.getByRole("button", { name: /Back to items/ }).click();
  await expect(page.getByRole("region", { name: "Live bill preview" })).toBeHidden();
});
