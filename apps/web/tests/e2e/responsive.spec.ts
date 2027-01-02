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
      const overflow = pageWidth > width ? await page.evaluate(() => [...document.body.querySelectorAll<HTMLElement>("*")].map(element => ({ tag: element.tagName.toLowerCase(), className: String(element.className).slice(0, 80), right: Math.round(element.getBoundingClientRect().right), width: Math.round(element.getBoundingClientRect().width) })).filter(element => element.right > window.innerWidth + 1).sort((a, b) => b.right - a.right).slice(0, 6)) : [];
      expect(pageWidth, `${route} overflows at ${width}px: ${JSON.stringify(overflow)}`).toBeLessThanOrEqual(width);
    }
  }

  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/login");
  await page.getByLabel("Username or email", { exact: true }).fill("admin@example.test");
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
      const overflow = pageWidth > width ? await page.evaluate(() => [...document.body.querySelectorAll<HTMLElement>("*")].map(element => ({ tag: element.tagName.toLowerCase(), className: String(element.className).slice(0, 80), right: Math.round(element.getBoundingClientRect().right), width: Math.round(element.getBoundingClientRect().width) })).filter(element => element.right > window.innerWidth + 1).sort((a, b) => b.right - a.right).slice(0, 6)) : [];
      expect(pageWidth, `${route} overflows at ${width}px: ${JSON.stringify(overflow)}`).toBeLessThanOrEqual(width);
      if (width <= 720) {
        await expect(page.getByRole("button", { name: "Open navigation menu" })).toBeVisible();
        await expect(page.locator(".pilot-mobile-nav")).toBeHidden();
      }
      if (route === "/reports") {
        const tabs = page.getByRole("navigation", { name: "Report type" });
        await expect(tabs).toBeVisible();
        const sizes = await tabs.getByRole("button").evaluateAll(buttons => buttons.map(button => ({ height: button.getBoundingClientRect().height })));
        expect(sizes).toHaveLength(7);
        const columns = await tabs.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(" ").length);
        expect(columns).toBeGreaterThanOrEqual(width <= 720 ? 1 : 2);
        expect(columns).toBeLessThanOrEqual(4);
        expect(sizes.every(size => size.height >= 44)).toBeTruthy();
      }
    }
  }

  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  const desktopNav = page.getByRole("navigation", { name: "Pilot sections" });
  for (const group of ["Operations", "Management", "Reports", "Settings"]) {
    const toggle = desktopNav.getByRole("button", { name: new RegExp(group) });
    if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  }
  const operationsToggle = desktopNav.getByRole("button", { name: /Operations/ });
  if (await operationsToggle.getAttribute("aria-expanded") !== "true") await operationsToggle.click();
  await expect(desktopNav.getByRole("link", { name: "Items", exact: true })).toBeVisible();
  for (const removed of ["Accounts & GST", "Payments", "Cash drawer", "People", "Liquor"]) {
    await expect(desktopNav.getByRole("link", { name: removed, exact: true })).toHaveCount(0);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  const moreMenu = page.getByRole("navigation", { name: "Pilot sections" });
  const mobileOperations = moreMenu.getByRole("button", { name: /Operations/ });
  if (await mobileOperations.getAttribute("aria-expanded") !== "true") await mobileOperations.click();
  const mobileSell = moreMenu.getByRole("link", { name: "Sell", exact: true });
  await expect(mobileSell).toBeVisible();
  await expect(mobileSell).toHaveAttribute("href", "/sales");
  await mobileSell.click();
  await expect(page).toHaveURL(/\/sales$/);
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await expect(moreMenu.getByRole("link", { name: "Items", exact: true })).toBeVisible();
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
  const filters = await page.getByRole("group", { name: "Filter items by category, brand or stock" }).boundingBox();
  const searchField = await page.getByLabel("Scan barcode or search product").boundingBox();
  expect(filters!.y).toBeGreaterThan(searchField!.y);
  const checkoutFooter = await page.locator("#bill-payment-area").evaluate(element => ({ height: element.getBoundingClientRect().height, items: Array.from(element.querySelectorAll(".bill-total, .payment-panel, .payment-row, .bill-actions, .summary-row, .bill-tax-details")).map(child => ({ className: child.className, text: child.textContent?.trim().slice(0, 50), height: child.getBoundingClientRect().height })) }));
  expect(checkoutFooter.height, `desktop checkout footer should stay compact: ${JSON.stringify(checkoutFooter.items)}`).toBeLessThan(160);
  await expect(page.getByText("Find a past bill", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Held bills", { exact: true })).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("Paid ₹0.00Left ₹0.00");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pos");
  await expect(page.locator(".current-bill-panel > .panel-title")).toBeHidden();
  await expect(page.locator(".mobile-bill-customer-controls").getByLabel("Customer", { exact: true })).toBeVisible();
  const mobileSearchButton = page.getByRole("button", { name: /Search items to add to bill/ });
  await expect(mobileSearchButton).toBeVisible();
  const saveBill = page.getByRole("button", { name: "Save bill", exact: true });
  await expect(saveBill).toBeDisabled();
  const mobileSearchBox = await mobileSearchButton.boundingBox();
  const billListBox = await page.locator(".bill-cart-wrap").boundingBox();
  expect(mobileSearchBox!.y).toBeLessThan(billListBox!.y);
  await mobileSearchButton.click();
  const picker = page.getByRole("dialog", { name: "Search items to add to bill" });
  await picker.getByLabel("Search bill items").fill("MILK-1L");
  await expect(picker.getByRole("button", { name: /Milk/ }).first()).toBeVisible();
  await picker.getByRole("button", { name: /Milk/ }).first().click();
  await expect(picker).toHaveCount(0);
  const quantity = page.getByRole("spinbutton", { name: "Quantity Milk 1L" });
  await quantity.press("Enter");
  const price = page.getByRole("textbox", { name: "Price Milk 1L" });
  await price.press("Enter");
  await expect(saveBill).toBeEnabled();
  await expect(page.getByRole("group", { name: "Payment method" })).toBeVisible();
  const checkoutBox = await page.locator(".sale-checkout").boundingBox();
  expect(checkoutBox!.y + checkoutBox!.height).toBeLessThanOrEqual(844);
  const cart = page.locator(".bill-cart-wrap");
  await cart.evaluate(element => {
    const row = element.querySelector(".bill-row:not(.bill-row-head)");
    for (let i = 0; row && i < 15; i++) row.parentElement?.appendChild(row.cloneNode(true));
    element.scrollTop = element.scrollHeight;
  });
  const scroll = await cart.evaluate(element => ({ top: element.scrollTop, height: element.scrollHeight, visible: element.clientHeight }));
  expect(scroll.height).toBeGreaterThan(scroll.visible);
  expect(scroll.top).toBeGreaterThan(0);
  await saveBill.click();
  await expect(page.getByRole("region", { name: "Receipt preview", exact: true })).toBeVisible();
});







