import { expect, test } from "@playwright/test";

test("breakage retries a lost response without deducting stock twice", async ({ page, request }) => {
  const login = await request.post("http://localhost:5088/api/v1/auth/login", { data: { email: "admin@example.test", password: "ChangeMe123!" } });
  expect(login.ok()).toBeTruthy();
  const auth = await login.json(); const headers = { Authorization: `Bearer ${auth.accessToken}` };
  const boot = await (await request.get("http://localhost:5088/api/v1/tenancy/bootstrap", { headers })).json();
  const product = (await (await request.get("http://localhost:5088/api/v1/products?sku=MILK-1L", { headers })).json()).items[0];
  const before = (await (await request.get("http://localhost:5088/api/v1/inventory/balances", { headers })).json()).find((row: { productId: string; warehouseId: string }) => row.productId === product.id && row.warehouseId === boot.warehouseId).quantityOnHand;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Username or email", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/pos$/);
  await page.goto("/breakage");
  const itemPicker = page.getByRole("combobox", { name: "Item", exact: true });
  await expect(itemPicker.locator("option").filter({ hasText: "Milk 1L" })).toHaveCount(1);
  for (const width of [320, 390, 768, 1366]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    if (width === 390) await page.getByRole("button", { name: "Open navigation menu" }).click();
    if (width === 390 || width === 1366) {
      const navigation = page.getByRole("navigation", { name: "Pilot sections" });
      const followsSettings = await navigation.getByRole("button", { name: "Settings", exact: true }).evaluate((settings, subscription) =>
        !!(settings.compareDocumentPosition(subscription as Node) & Node.DOCUMENT_POSITION_FOLLOWING), await navigation.getByRole("link", { name: "Subscription", exact: true }).elementHandle());
      expect(followsSettings).toBeTruthy();
      if (width === 390) await page.getByRole("button", { name: "Close navigation menu" }).first().click();
    }
    if (width === 390 || width === 1366) await page.screenshot({ path: `test-results/breakage-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await itemPicker.selectOption(product.id);
  await page.getByLabel("Damaged quantity").fill("1");
  await page.getByLabel("Reason").fill("Broken during test");
  let responseLost!: () => void;
  const serverFinished = new Promise<void>(resolve => { responseLost = resolve; });
  await page.route("**/api/v1/inventory/adjustments", async route => { await route.fetch(); await route.abort("failed"); responseLost(); }, { times: 1 });
  await page.getByRole("button", { name: "Record breakage" }).click();
  await expect(page.getByText("Confirm a pending entry")).toBeVisible();
  await serverFinished;
  await expect(page.getByRole("alert").filter({ hasText: "may have been saved" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Retry pending entry" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Breakage recorded" })).toBeVisible();
  const after = (await (await request.get("http://localhost:5088/api/v1/inventory/balances", { headers })).json()).find((row: { productId: string; warehouseId: string }) => row.productId === product.id && row.warehouseId === boot.warehouseId).quantityOnHand;
  expect(after).toBe(before - 1);
});
