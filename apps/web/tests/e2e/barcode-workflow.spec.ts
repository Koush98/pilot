import { expect, test } from "@playwright/test";

test("items get barcodes and scanner input adds only exact matches", async ({ page }) => {
  test.setTimeout(90000);
  await page.goto("/login");
  await page.getByLabel("Username or email", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/pos$/);

  await page.goto("/items");
  const itemName = `Barcode test ${Date.now()}`;
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Item details" });
  await editor.getByLabel("Item name", { exact: true }).fill(itemName);
  await editor.getByLabel("Selling price", { exact: true }).fill("25");
  await expect(editor.getByLabel("Barcode", { exact: true })).toHaveValue("");
  await editor.getByRole("button", { name: "Save item" }).click();
  const status = page.getByRole("status").filter({ hasText: /Barcode: PLT[0-9A-F]{20}/ });
  await expect(status).toBeVisible();
  const generated = (await status.innerText()).match(/PLT[0-9A-F]{20}/)![0];
  await page.getByRole("textbox", { name: "Search items" }).fill(itemName);
  await page.getByRole("button", { name: `Edit ${itemName}`, exact: true }).click();
  await expect(editor.getByLabel("Barcode", { exact: true })).toHaveValue(generated);
  const popupPromise = page.waitForEvent("popup");
  await editor.getByRole("button", { name: "Print saved barcode label" }).click();
  const label = await popupPromise;
  await expect(label.getByText(generated, { exact: true })).toBeVisible();
  expect(await label.locator("svg rect").count()).toBeGreaterThan(10);
  await label.close();

  await page.goto("/pos");
  const scan = page.getByLabel("Scan barcode or search product", { exact: true });
  await page.getByRole("button", { name: "USB scanner mode", exact: true }).click();
  await scan.fill("8901000000028");
  await scan.press("Enter");
  const quantity = page.getByRole("spinbutton", { name: "Quantity Milk 1L", exact: true });
  await expect(quantity).toHaveValue("1");
  await expect(scan).toBeFocused();
  await scan.fill("8901000000028");
  await scan.press("Enter");
  await expect(quantity).toHaveValue("2");
  await scan.fill("890100000002");
  await scan.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "was not found" })).toBeVisible();
  await expect(quantity).toHaveValue("2");
  await expect(page.getByRole("link", { name: "Add item in a new tab" })).toBeVisible();
});

test("printer setup remembers paper size and opens a test receipt", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username or email", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/pos$/);
  await page.goto("/settings/printer");
  await page.getByLabel("Paper size").selectOption("58");
  await page.reload();
  await expect(page.getByLabel("Paper size")).toHaveValue("58");
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open test receipt" }).click();
  const receipt = await popupPromise;
  await expect(receipt.getByText("This is a test print, not a sale.")).toBeVisible();
  await expect(receipt.getByText("Test receipt · 58 mm thermal paper")).toBeVisible();
  await receipt.close();
});
