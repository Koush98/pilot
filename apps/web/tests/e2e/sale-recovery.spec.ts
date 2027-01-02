import { expect, test } from "@playwright/test";

test("an interrupted checkout can be retried after reload without creating another bill", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Username or email").fill("admin@example.test");
  await page.getByLabel("Password").fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/pos$/);
  await page.getByRole("button", { name: /Search items to add to bill/ }).click();
  await page.getByRole("button", { name: /Milk 1L/ }).click();
  await expect(page.getByRole("dialog", { name: "Search items to add to bill" })).toHaveCount(0);
  let original = "";
  let savedSaleId = "";
  await page.route("**/api/v1/sales/complete", async route => {
    original = route.request().postData()!;
    const response = await route.fetch();
    expect(response.ok()).toBeTruthy();
    savedSaleId = (await response.json()).id;
    await route.abort("failed");
  }, { times: 1 });
  await page.getByRole("button", { name: "Save bill", exact: true }).click();
  await expect(page.getByRole("button", { name: "Retry same bill" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Retry same bill" })).toBeVisible();
  const retryRequest = page.waitForRequest(request => request.url().endsWith("/api/v1/sales/complete") && request.method() === "POST");
  const retryResponse = page.waitForResponse(response => response.url().endsWith("/api/v1/sales/complete") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Retry same bill" }).click();
  expect((await retryRequest).postData()).toBe(original);
  const replay = await (await retryResponse).json();
  expect(replay.id).toBe(savedSaleId);
  expect(replay.idempotentReplay).toBe(true);
  await expect(page.getByRole("region", { name: "Receipt preview" })).toBeVisible();
});

test("checkout does not send a sale when recovery storage is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("pilot-pending-sale:")) throw new DOMException("Storage blocked", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Username or email").fill("admin@example.test");
  await page.getByLabel("Password").fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/pos$/);
  await page.getByRole("button", { name: /Search items to add to bill/ }).click();
  await page.getByRole("button", { name: /Milk 1L/ }).click();
  await expect(page.getByRole("dialog", { name: "Search items to add to bill" })).toHaveCount(0);
  let salesSent = 0;
  page.on("request", request => { if (request.method() === "POST" && request.url().endsWith("/api/v1/sales/complete")) salesSent++; });
  await page.getByRole("button", { name: "Save bill", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "This browser cannot safely" })).toContainText("No bill was sent");
  expect(salesSent).toBe(0);
});

test("mobile billing keeps item controls and payment reachable on small phones", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/login");
  await page.getByLabel("Username or email").fill("admin@example.test");
  await page.getByLabel("Password").fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/pos$/);
  await page.getByRole("button", { name: /Search items to add to bill/ }).click();
  const picker = page.getByRole("dialog", { name: "Search items to add to bill" });
  const item = picker.getByRole("button", { name: /Milk 1L/ });
  await expect(item).toBeVisible();
  const itemBox = await item.boundingBox();
  expect(itemBox!.width).toBeGreaterThan(240);
  await item.click();
  await expect(picker).toHaveCount(0);
  const plus = page.getByRole("button", { name: "Increase quantity Milk 1L" });
  const box = await plus.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await plus.click();
  await expect(page.getByRole("spinbutton", { name: "Quantity Milk 1L" })).toHaveValue("2");
  await page.getByRole("textbox", { name: "Price Milk 1L" }).fill("68.50");
  await page.getByRole("textbox", { name: "Discount Milk 1L" }).fill("0.50");
  await expect(page.locator(".bill-sum strong")).toContainText("136.50");
  await expect(page.getByRole("button", { name: "Save bill", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a rate-limited checkout retains its transaction for retry", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Username or email").fill("admin@example.test");
  await page.getByLabel("Password").fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/pos$/);
  await page.getByRole("button", { name: /Search items to add to bill/ }).click();
  await page.getByRole("button", { name: /Milk 1L/ }).click();
  await expect(page.getByRole("dialog", { name: "Search items to add to bill" })).toHaveCount(0);
  let original = "";
  await page.route("**/api/v1/sales/complete", async route => {
    original = route.request().postData()!;
    await route.fulfill({ status: 429, contentType: "application/json", body: "{}" });
  }, { times: 1 });
  await page.getByRole("button", { name: "Save bill", exact: true }).click();
  await expect(page.getByRole("button", { name: "Retry same bill" })).toBeVisible();
  await page.reload();
  const retryRequest = page.waitForRequest(request => request.url().endsWith("/api/v1/sales/complete") && request.method() === "POST");
  await page.getByRole("button", { name: "Retry same bill" }).click();
  expect((await retryRequest).postData()).toBe(original);
  await expect(page.getByRole("region", { name: "Receipt preview" })).toBeVisible();
});

test("offline cash bill is durable and receives its invoice only after reconnect", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Username or email").fill("admin@example.test");
  await page.getByLabel("Password").fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/pos$/);
  await page.getByRole("button", { name: /Search items to add to bill/ }).click();
  await expect(page.getByRole("button", { name: /Milk 1L/ })).toBeVisible();
  await page.getByRole("button", { name: /Milk 1L/ }).click();
  await expect(page.getByRole("dialog", { name: "Search items to add to bill" })).toHaveCount(0);
  await context.setOffline(true);
  await expect(page.getByRole("status").filter({hasText:"Offline:"})).toBeVisible();
  await page.getByRole("button", { name: "Save bill", exact: true }).click();
  await expect(page.getByText(/Provisional bill saved on this device/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Receipt preview" })).toHaveCount(0);
  // Session recovery is not the source of truth: remove the tab-local copies.
  await page.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith("pilot-pending-sale:")).forEach(k => sessionStorage.removeItem(k)));
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByRole("button", { name: "Retry same bill" })).toBeVisible();
  await page.getByRole("button", { name: "Retry same bill" }).click();
  await expect(page.getByRole("region", { name: "Receipt preview" })).toBeVisible();
});
