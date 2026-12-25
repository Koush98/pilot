import { expect, test } from "@playwright/test";

const viewports = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 768, height: 1024 },
  { width: 1024, height: 900 },
  { width: 1366, height: 768 }
];
const privateRoutes = [
  "/",
  "/items",
  "/pos",
  "/reports",
  "/sales",
  "/stock",
  "/parties",
  "/administration"
];

test("public and shop pages stay inside phone, tablet and desktop viewports", async ({ page }) => {
  test.setTimeout(120000);

  for (const route of ["/login", "/register"]) {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await page.getByRole("main").waitFor();
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      const width = viewport.width;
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
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      const width = viewport.width;
      const pageWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
      expect(pageWidth, `${route} overflows at ${width}px`).toBeLessThanOrEqual(width);
      if (width <= 720) {
        const clearance = await page.evaluate(() => {
          document.documentElement.style.scrollBehavior = "auto";
          const appMain = document.querySelector<HTMLElement>(".app-main")!;
          const nav = document.querySelector<HTMLElement>(".pilot-mobile-nav")!;
          const marker = document.createElement("div"); marker.style.height = "1px"; marker.setAttribute("aria-hidden", "true"); appMain.append(marker);
          window.scrollTo(0, document.body.scrollHeight);
          const result = { contentBottom: marker.getBoundingClientRect().bottom, navTop: nav.getBoundingClientRect().top, paddingBottom: Number.parseFloat(getComputedStyle(appMain).paddingBottom), navHeight: nav.getBoundingClientRect().height };
          marker.remove(); return result;
        });
        expect(clearance.paddingBottom, `${route} app shell needs room for the fixed navigation`).toBeGreaterThanOrEqual(clearance.navHeight - 1);
        expect(clearance.contentBottom, `${route} content should scroll above mobile navigation at ${width}px`).toBeLessThanOrEqual(clearance.navTop + 1);
      }
      if (route === "/reports") {
        const selector = page.locator('select[aria-label="Report type"]');
        if (width <= 720) {
          await expect(selector).toBeVisible();
          await expect(page.getByRole("navigation", { name: "Report type" })).toBeHidden();
        } else {
          const tabs = page.getByRole("navigation", { name: "Report type" });
          const sizes = await tabs.getByRole("button").evaluateAll(buttons => buttons.map(button => ({ x: button.getBoundingClientRect().x, y: button.getBoundingClientRect().y, width: button.getBoundingClientRect().width, height: button.getBoundingClientRect().height })));
          expect(sizes).toHaveLength(7);
          const columns = await tabs.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(" ").length);
          expect(columns).toBeGreaterThanOrEqual(2);
          expect(columns).toBeLessThanOrEqual(4);
          expect(sizes.every(size => size.height >= 44)).toBeTruthy();
        }
      }
    }
  }

  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  const desktopNav = page.getByRole("navigation", { name: "Pilot sections" });
  await expect(desktopNav.getByRole("group", { name: "Workspace" })).toBeVisible();
  await expect(desktopNav.getByRole("group", { name: "Operations" })).toBeVisible();
  await expect(desktopNav.getByRole("group", { name: "Preferences" })).toBeVisible();
  await expect(desktopNav.getByRole("link", { name: "Sales history" })).toBeVisible();
  for (const removed of ["Accounts & GST", "Payments", "Cash drawer", "People", "Liquor"]) {
    await expect(desktopNav.getByRole("link", { name: removed, exact: true })).toHaveCount(0);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "More" }).click();
  const moreMenu = page.locator("#pilot-mobile-more");
  await expect(moreMenu.getByRole("link", { name: "Sales history" })).toBeVisible();
  for (const removed of ["Accounts & GST", "Payments", "Cash drawer", "People", "Liquor"]) {
    await expect(moreMenu.getByRole("link", { name: removed, exact: true })).toHaveCount(0);
  }
  await page.setViewportSize({ width: 1366, height: 900 });
  for (const route of ["/accounts", "/cash-drawer", "/liquor", "/people"]) {
    const response = await page.goto(route);
    expect(response?.status(), `${route} should be removed`).toBe(404);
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
  expect(checkoutFooter.height, `desktop checkout footer should stay compact: ${JSON.stringify(checkoutFooter.items)}`).toBeLessThan(150);
  await expect(page.getByText("Find a past bill", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Held bills", { exact: true })).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("Paid ₹0.00Left ₹0.00");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(100);
  await page.waitForTimeout(100);
  await expect(page.locator(".pos-header")).toBeHidden();
  await expect(page.locator(".current-bill-panel > .panel-title")).toBeHidden();
  await expect(page.locator(".mobile-bill-customer-controls").getByLabel("Customer", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Scan barcode or search product")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Save bill/ })).toHaveCount(0);
  const customerBox = await page.locator(".mobile-bill-customer-controls").getByLabel("Customer", { exact: true }).boundingBox();
  const mobileSearchBox = await page.getByLabel("Scan barcode or search product").boundingBox();
  const mobileFiltersBox = await page.getByRole("group", { name: "Filter items by category or stock" }).boundingBox();
  const billListBox = await page.locator(".bill-cart-wrap").boundingBox();
  expect(customerBox!.y).toBeLessThan(mobileSearchBox!.y);
  expect(mobileFiltersBox!.y).toBeLessThan(mobileSearchBox!.y);
  expect(mobileSearchBox!.y).toBeLessThan(billListBox!.y);
  const mobileSearch = page.getByLabel("Scan barcode or search product");
  await mobileSearch.fill("MILK-1L");
  await expect(page.getByRole("button", { name: /Milk/ }).first()).toBeVisible();
  await mobileSearch.press("Enter");
  const quantity = page.getByRole("spinbutton", { name: "Quantity Milk 1L" });
  await expect(quantity).toBeFocused();
  await quantity.press("Enter");
  const price = page.getByRole("spinbutton", { name: "Price Milk 1L" });
  await expect(price).toBeFocused();
  await price.press("Enter");
  await expect(mobileSearch).toBeFocused();
  await expect(page.getByRole("button", { name: "Pay", exact: true })).toBeEnabled();
  const mobilePayBar = page.locator(".mobile-pay-bar");
  await expect(page.getByLabel("Payment type", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Paid amount", { exact: true })).toBeVisible();
  const mobilePayBarBefore = await mobilePayBar.boundingBox();
  const navigation = await page.getByRole("navigation", { name: "Main navigation" }).boundingBox();
  expect(mobilePayBarBefore!.y + mobilePayBarBefore!.height).toBeLessThanOrEqual(navigation!.y + 1);
  const cart = page.locator(".bill-cart-wrap");
  await cart.evaluate(element => {
    const row = element.querySelector(".bill-row:not(.bill-row-head)");
    for (let i = 0; row && i < 15; i++) row.parentElement?.appendChild(row.cloneNode(true));
    element.scrollTop = element.scrollHeight;
  });
  const scroll = await cart.evaluate(element => ({ top: element.scrollTop, height: element.scrollHeight, visible: element.clientHeight }));
  expect(scroll.height).toBeGreaterThan(scroll.visible);
  expect(scroll.top).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Take payment", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Receipt preview", exact: true })).toBeVisible();
  await expect(page.locator(".payment-settlement:visible")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Items", exact: true })).toHaveCount(0);
  await expect(mobilePayBar).toBeHidden();
});







