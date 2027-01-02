import { expect, test } from "@playwright/test";

test("phone item form and short-screen billing remain scrollable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto("/login");
  await page.getByLabel("Username or email", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/pos$/);
  await page.goto("/items");
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  const item = page.getByRole("dialog", { name: "Item details" });
  const form = item.locator(".item-form");
  await expect(item.getByRole("button", { name: "Save item" })).toBeInViewport();
  await page.screenshot({ path: "test-results/item-editor-mobile.png" });
  await form.hover(); await page.mouse.wheel(0, 600);
  await expect.poll(() => form.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await expect(item.getByRole("button", { name: "Save item" })).toBeInViewport();
  await item.getByLabel("Item name", { exact: true }).fill(`Phone item ${Date.now()}`);
  await item.getByLabel("Selling price", { exact: true }).fill("25");
  await item.getByRole("button", { name: "Save item" }).click();
  await expect(item).toHaveCount(0);

  await page.goto("/purchases/new");
  for (const name of ["Milk 1L", "Rice 5kg", "Shampoo 180ml"]) {
    await page.getByRole("button", { name: /Search items to add/ }).click();
    const picker = page.getByRole("dialog", { name: "Find purchase items" });
    await picker.getByLabel("Search purchase items").fill(name);
    await picker.getByRole("button", { name: new RegExp(name) }).first().click();
  }
  const purchase = page.locator(".purchase-pos-bill");
  await purchase.hover(); await page.mouse.wheel(0, 1000);
  await expect.poll(() => purchase.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Receive purchase" })).toBeInViewport();

  await page.goto("/pos");
  await page.getByRole("button", { name: /Search items to add to bill/ }).click();
  const picker = page.getByRole("dialog", { name: "Search items to add to bill" });
  await picker.getByLabel("Search bill items").fill("MILK-1L");
  await picker.getByRole("button", { name: /Milk/ }).first().click();
  await picker.getByRole("button", { name: /Done · 1 item/ }).click();
  const bill = page.locator(".current-bill-panel");
  await bill.hover(); await page.mouse.wheel(0, 1000);
  await expect(page.getByRole("button", { name: "Save bill", exact: true })).toBeInViewport();
  await expect(page.getByRole("button", { name: "Save bill", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
  await page.getByRole("button", { name: "Save bill", exact: true }).click();
  await expect(page.getByRole("region", { name: "Receipt preview", exact: true })).toBeVisible();
  await page.goto("/sales");
  await page.getByRole("button", { name: /View receipt/ }).first().click();
  await expect(page.locator(".sales-receipt-dialog")).toBeVisible();
  await page.locator(".pilot-mobile-menu-button").dispatchEvent("click");
  await expect(page.locator(".pilot-sidebar")).toHaveClass(/drawer-open/);
  await page.getByRole("button", { name: "Close receipt" }).dispatchEvent("click");
  await page.locator(".pilot-drawer-close").click();
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
  await page.locator(".pilot-mobile-menu-button").click();
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("hidden");
  await page.setViewportSize({ width: 1100, height: 800 });
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
  await page.setViewportSize({ width: 390, height: 600 });
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("hidden");
  await page.locator(".pilot-drawer-close").click();
});
