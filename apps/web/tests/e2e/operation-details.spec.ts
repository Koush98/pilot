import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("purchase details and sales receipts open in accessible dialogs", async ({ page, request }) => {
  const login = await request.post("http://localhost:5088/api/v1/auth/login", { data: { email: "admin@example.test", password: "ChangeMe123!" } });
  expect(login.ok()).toBeTruthy();
  const { accessToken } = await login.json(); const headers = { Authorization: `Bearer ${accessToken}` };
  const boot = await (await request.get("http://localhost:5088/api/v1/tenancy/bootstrap", { headers })).json();
  const product = (await (await request.get("http://localhost:5088/api/v1/products?sku=MILK-1L", { headers })).json()).items[0];
  const invoice = `MODAL-${Date.now()}`;
  const purchaseResponse = await request.post("http://localhost:5088/api/v1/purchases", { headers, data: {
    clientGeneratedId: randomUUID(), locationId: boot.locationId, warehouseId: boot.warehouseId,
    supplierName: "Modal test supplier", invoiceNumber: invoice, invoiceDate: new Date().toISOString().slice(0, 10),
    lines: [{ productId: product.id, quantity: 3, unitCost: 10 }], taxableAmount: 30, paidAmount: 0
  } });
  expect(purchaseResponse.ok(), await purchaseResponse.text()).toBeTruthy();
  const purchase = await purchaseResponse.json();
  const saleResponse = await request.post("http://localhost:5088/api/v1/sales/complete", { headers, data: {
    locationId: boot.locationId, terminalId: boot.terminalId, customerId: null, clientGeneratedId: randomUUID(),
    lines: [{ productId: product.id, quantity: 1, discountAmount: 0 }],
    payments: [{ method: "Cash", amount: product.price, amountTendered: product.price, reference: null }]
  } });
  expect(saleResponse.ok(), await saleResponse.text()).toBeTruthy();
  const sale = await saleResponse.json();
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("/login");
  await page.getByLabel("Username or email", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/pos$/);
  await page.goto("/purchases");
  const row = page.locator(".purchase-register-list article").filter({ hasText: invoice });
  await expect(row).toBeVisible();
  await page.route(`**/api/v1/purchases/${purchase.id}`, route => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Temporary test failure" }) }), { times: 1 });
  await row.getByRole("button", { name: "View details" }).click();
  const details = page.getByRole("dialog", { name: /Purchase details/ });
  await expect(details).toBeVisible();
  await expect(details.getByRole("alert")).toContainText("Temporary test failure");
  await details.getByRole("button", { name: "Try again" }).click();
  await expect(details).toContainText(invoice);
  await expect(details).toContainText("Milk 1L");
  await expect(details).toContainText("Main Store Warehouse");
  await expect(page.locator(".purchase-register-list .purchase-detail-panel")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({ path: "test-results/purchase-details-mobile.png" });
  await details.locator(".purchase-return-form label").first().locator("input").fill("1");
  await details.getByLabel("Credit note taxable").fill("10");
  await details.getByLabel("Reason", { exact: true }).fill("Damaged test item");
  await details.getByRole("button", { name: "Record return & supplier credit" }).click();
  await expect(details.getByRole("status").filter({ hasText: "Supplier credit note recorded" })).toBeVisible();
  await expect(details).toContainText("Damaged test item");
  await page.keyboard.press("Escape");
  await expect(details).not.toBeVisible();
  let startRequest!: () => void; let releaseRequest!: () => void;
  const started = new Promise<void>(resolve => { startRequest = resolve; });
  const release = new Promise<void>(resolve => { releaseRequest = resolve; });
  await page.route(`**/api/v1/purchases/${purchase.id}`, async route => { startRequest(); await release; await route.continue(); }, { times: 1 });
  await row.getByRole("button", { name: "View details" }).click();
  await started;
  await details.getByRole("button", { name: "Close Purchase details", exact: true }).click();
  releaseRequest();
  await expect(details).not.toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });
  await row.getByRole("button", { name: "View details" }).click();
  await expect(details).toContainText(invoice);
  await details.getByRole("button", { name: /Close Purchase details/ }).click();
  await expect(details).not.toBeVisible();
  await page.goto("/sales");
  await page.getByRole("button", { name: `View receipt ${sale.invoiceNumber}` }).click();
  await expect(page.getByRole("dialog", { name: `Receipt ${sale.invoiceNumber}` })).toBeVisible();
  await page.getByRole("button", { name: "Close receipt" }).click();
});
