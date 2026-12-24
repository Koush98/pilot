import { expect, test } from "@playwright/test";

test("liquor profile, case/free receipt, breakage and stock book reconcile", async ({ page, request }) => {
  page.on("dialog", d => d.accept());
  const auth = await request.post("http://localhost:5088/api/v1/auth/login", { data: { email: "admin@example.test", password: "ChangeMe123!" } });
  expect(auth.ok()).toBeTruthy(); const { accessToken } = await auth.json(); const headers = { Authorization: `Bearer ${accessToken}` };
  const api = "http://localhost:5088/api/v1";
  const milk = (await (await request.get(`${api}/products?sku=MILK-1L`, { headers })).json()).items[0];
  const suffix = crypto.randomUUID().slice(0, 8);
  const response = await request.post(`${api}/products`, { headers, data: { categoryId: milk.categoryId, taxCategoryId: milk.taxCategoryId, name: `Liquor ${suffix}`, sku: `LIQ-${suffix}`, unitOfMeasure: "bottle", price: 10, currency: "INR", isStockTracked: true } });
  expect(response.ok()).toBeTruthy(); const product = await response.json();
  await page.goto("/login"); await page.getByLabel("Email", { exact: true }).fill("admin@example.test"); await page.getByLabel("Password", { exact: true }).fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await expect(page).toHaveURL(/\/pos$/);
  await page.goto("/liquor");
  await page.getByLabel("Find product", { exact: true }).fill(product.name);
  await page.getByRole("combobox", { name: "Catalog product", exact: true }).selectOption(product.id);
  await page.getByLabel("Brand", { exact: true }).fill(`Brand ${suffix}`); await page.getByLabel("Manufacturer", { exact: true }).fill("Maker");
  await page.getByLabel("Excise code", { exact: true }).fill("REFERENCE-ONLY");
  await page.getByRole("button", { name: "Save liquor profile", exact: true }).click();
  await expect(page.getByRole("cell", { name: `Brand ${suffix}`, exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Stock Documents", exact: true }).click();
  await page.getByLabel("Supplier", { exact: true }).fill("Test Supplier"); await page.getByLabel("Supplier invoice", { exact: true }).fill(`INV-${suffix}`);
  await page.getByLabel("Transport pass", { exact: true }).fill(`TP-${suffix}`); await page.getByLabel("Reason", { exact: true }).fill("Source-derived bottle receipt");
  await page.getByRole("combobox", { name: "Line item 1", exact: true }).selectOption(product.id);
  await page.getByLabel("cases 1", { exact: true }).fill("2"); await page.getByLabel("loose 1", { exact: true }).fill("3"); await page.getByLabel("free 1", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Record stock document", exact: true }).click();
  await page.getByRole("dialog", { name: "Record liquor document" }).getByRole("button", { name: "Record document" }).click();
  const receipt = page.getByRole("region", { name: "Stock document receipt", exact: true });
  await expect(receipt).toContainText("PurchaseReceipt"); await expect(receipt.getByRole("cell", { name: "28", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Record stock document", exact: true })).toBeEnabled();
  await page.getByRole("combobox", { name: "Document type", exact: true }).selectOption("Breakage");
  await page.getByLabel("cases 1", { exact: true }).fill("0"); await page.getByLabel("loose 1", { exact: true }).fill("2");
  const breakageReason = `Broken bottles ${suffix}`;
  await page.getByLabel("Reason", { exact: true }).fill(breakageReason); await page.getByRole("button", { name: "Record stock document", exact: true }).click(); await page.getByRole("dialog", { name: "Record liquor document" }).getByRole("button", { name: "Record document" }).click();
  await expect(receipt).toContainText("Breakage"); await expect(receipt).toContainText(breakageReason);
  await page.getByRole("tab", { name: "Stock Book", exact: true }).click(); await page.getByRole("button", { name: "Run stock book", exact: true }).click();
  const row = page.getByRole("row").filter({ has: page.getByRole("cell", { name: product.name, exact: true }) });
  await expect(row.getByRole("cell", { name: "26", exact: true })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download stock book JSON", exact: true }).click()]);
  expect(download.suggestedFilename()).toBe("liquor-stock-book.json");
  const stream = await download.createReadStream(); const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  expect(JSON.parse(Buffer.concat(chunks).toString()).find((r: { productId: string }) => r.productId === product.id).closing).toBe(26);
  await page.reload(); await page.getByRole("tab", { name: "Stock Documents", exact: true }).click(); await expect(page.getByRole("cell", { name: breakageReason, exact: true })).toBeVisible();
  for (const width of [1366, 768, 390]) {
    await page.setViewportSize({ width, height: 900 }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.screenshot({ path: `test-results/liquor-${width}.png`, fullPage: true });
  }
});
