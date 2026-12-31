import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

const viewports = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1366, height: 768 }
];
const phase = process.env.UI_AUDIT_PHASE ?? "after";

test("capture requested billing, items and reports viewport references", async ({ page }) => {
  test.setTimeout(120000);
  const output = resolve(process.cwd(), "artifacts", "ui-audit", phase);
  await mkdir(output, { recursive: true });
  await page.goto("/login");
  await page.getByLabel("Username or email", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/pos$/);

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto("/pos");
    if (viewport.width <= 720) {
      await page.getByRole("button", { name: /Search items to add to bill/ }).click();
      const picker = page.getByRole("dialog", { name: "Search items to add to bill" });
      await picker.getByLabel("Search bill items").fill("MILK-1L");
      const product = picker.locator(".product-tile").filter({ hasText: "Milk" }).first();
      await expect(product).toBeVisible();
      await product.click();
      await picker.getByRole("button", { name: /Done · 1 item/ }).click();
    } else {
      const search = page.getByLabel("Scan barcode or search product");
      await search.fill("MILK-1L");
      const product = page.locator(".product-results.search-open .product-tile").filter({ hasText: "Milk" }).first();
      await expect(product).toBeVisible();
      await product.click();
    }
    await page.screenshot({ path: resolve(output, `pos-${viewport.width}x${viewport.height}.png`), fullPage: true });
    await expect.poll(() => page.locator("body").evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(15);
    const inputFontSize = await page.locator("input:not([type=checkbox]):not([type=radio]):not([type=file])").first().evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize));
    expect(inputFontSize, `mobile billing field text at ${viewport.width}px`).toBeGreaterThanOrEqual(viewport.width <= 720 ? 12 : 14);
    if (viewport.width <= 720) {
      const touchTargets = await page.locator(".mobile-search-launch, .mobile-bill-customer-controls .customer-select, .mobile-bill-customer-controls .customer-picker-add, .sale-checkout-methods button, .sale-checkout-payment input, .sale-checkout-save, .sale-checkout-meta button").evaluateAll(elements => elements.map(element => ({ className: element.className, height: element.getBoundingClientRect().height })));
      expect(touchTargets.every(target => target.height >= 40), JSON.stringify(touchTargets)).toBeTruthy();
      const line = page.locator(".bill-row:not(.bill-row-head)").first();
      const fields = await Promise.all([line.locator(".bill-row-item strong").boundingBox(), line.locator(".bill-price").boundingBox(), line.locator(".bill-qty").boundingBox(), line.locator("b").first().boundingBox(), line.locator(".bill-remove").boundingBox()]);
      const row = await line.boundingBox();
      expect(fields.every(field => field!.y >= row!.y - 1 && field!.y + field!.height <= row!.y + row!.height + 1), "mobile item controls should stay on one line").toBeTruthy();
      await expect(page.getByRole("group", { name: "Payment method" })).toBeVisible();
      await expect(page.getByRole("spinbutton", { name: "Payment amount", exact: true })).toBeVisible();
    }

    for (const route of ["/items", "/reports"]) {
      await page.goto(route);
      if (route === "/items") await expect(page.locator(".item-loading-state")).toBeHidden();
      if (route === "/reports") {
        await page.getByRole("navigation", { name: "Report type" }).getByRole("button", { name: /^Sales Invoices/ }).click();
        await expect(page.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
        await page.waitForTimeout(500);
      }
      await page.screenshot({ path: resolve(output, `${route.slice(1)}-${viewport.width}x${viewport.height}.png`), fullPage: true });
    }
  }
});
