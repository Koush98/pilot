import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

const viewports = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 844, height: 390 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1366, height: 768 }
];

test("responsive billing, catalogue, sales, reports and dashboard regressions", async ({ page }) => {
  test.setTimeout(180000);
  const screenshots = resolve(process.cwd(), "artifacts", "responsive-regressions");
  await mkdir(screenshots, { recursive: true });
  await page.goto("/login");
  await page.getByLabel("Username or email", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/pos$/);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: /Search items to add to bill/ }).click();
  const seedPicker = page.getByRole("dialog", { name: "Search items to add to bill" });
  await seedPicker.getByLabel("Search bill items").fill("MILK-1L");
  await seedPicker.getByRole("button", { name: /Milk/ }).first().click();
  await seedPicker.getByRole("button", { name: /Done · 1 item/ }).click();
  await page.getByRole("spinbutton", { name: "Quantity Milk 1L", exact: true }).press("Enter");
  await page.getByRole("textbox", { name: "Price Milk 1L", exact: true }).press("Enter");
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  const receipt = page.getByRole("region", { name: "Receipt preview", exact: true });
  await expect(receipt).toBeVisible();
  await receipt.getByRole("button", { name: "New bill", exact: true }).click();

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto("/pos");
    if (viewport.width <= 720) {
      const customerBox = await page.locator(".mobile-bill-customer-controls").getByLabel("Customer", { exact: true }).boundingBox();
      expect(customerBox!.width).toBeGreaterThanOrEqual(96);
      await expect(page.getByRole("button", { name: /Search items to add to bill/ })).toBeVisible();
      await expect(page.locator(".product-results.search-open")).toBeHidden();
      await page.getByRole("button", { name: /Search items to add to bill/ }).click();
      const picker = page.getByRole("dialog", { name: "Search items to add to bill" });
      await picker.getByLabel("Search bill items").fill("MILK-1L");
      const milk = picker.locator(".product-tile").filter({ hasText: "Milk" }).first();
      await expect(milk).toBeVisible();
      await milk.click();
      await picker.getByRole("button", { name: /Done · 1 item/ }).click();
    } else {
      const search = page.getByLabel("Scan barcode or search product");
      await search.fill("MILK-1L");
      const milk = page.locator(".product-results.search-open .product-tile").filter({ hasText: "Milk" }).first();
      await expect(milk).toBeVisible();
      await search.press("Enter");
    }
    const line = page.locator(".bill-row:not(.bill-row-head)").first();
    const lineName = line.locator(".bill-row-item strong");
    await expect(lineName).toBeVisible();
    await expect(lineName).toContainText("Milk");
    if (viewport.width <= 720) {
      const mobilePrice = page.getByRole("textbox", { name: "Price Milk 1L", exact: true });
      await mobilePrice.fill("124.50");
      await expect(mobilePrice).toHaveValue("124.50");
      expect((await mobilePrice.boundingBox())!.width).toBeGreaterThanOrEqual(48);
      const controlY = await Promise.all([
        line.locator(".bill-row-item strong").boundingBox(),
        mobilePrice.boundingBox(),
        line.locator(".bill-qty").boundingBox(),
        line.locator("b").first().boundingBox(),
        line.locator(".bill-remove").boundingBox()
      ]);
      const rowBox = await line.boundingBox();
      expect(controlY.every(box => box!.y >= rowBox!.y - 1 && box!.y + box!.height <= rowBox!.y + rowBox!.height + 1), JSON.stringify({ rowBox, controlY })).toBeTruthy();
      await expect(page.locator(".mobile-payment-method span")).toHaveText("Type");
      await expect(page.locator(".mobile-payment-amount span")).toHaveText("Paid");
      await expect(page.getByRole("button", { name: "Pay", exact: true })).toBeVisible();
    }
    if (viewport.width === 320) {
      const lineBox = await line.boundingBox();
      const cartBox = await page.locator(".bill-cart-wrap").boundingBox();
      expect(lineBox!.y).toBeGreaterThanOrEqual(cartBox!.y - 1);
      expect(lineBox!.y + lineBox!.height).toBeLessThanOrEqual(cartBox!.y + cartBox!.height + 1);
    }
    if (viewport.width === 768 || (viewport.width === 844 && viewport.height === 390)) {
      await page.screenshot({ path: resolve(screenshots, `pos-${viewport.width}x${viewport.height}.png`) });
      const total = page.locator(".bill-sum strong");
      const save = page.getByRole("button", { name: /^Save bill/ });
      await expect(total).toBeVisible();
      await expect(save).toBeVisible();
      const totalBox = await total.boundingBox();
      const saveBox = await save.boundingBox();
      expect(totalBox!.y + totalBox!.height).toBeLessThanOrEqual(viewport.height);
      expect(saveBox!.y + saveBox!.height).toBeLessThanOrEqual(viewport.height);
    }
    if (viewport.width === 1024 || viewport.width === 1366) {
      const price = page.getByRole("textbox", { name: "Price Milk 1L", exact: true });
      await price.fill("12499.50");
      await expect(price).toHaveValue("12499.50");
      const priceBox = await price.boundingBox();
      expect(priceBox!.width).toBeGreaterThanOrEqual(86);
      if (viewport.width === 1024) {
        const customer = page.locator(".desktop-bill-customer-controls").getByLabel("Customer", { exact: true });
        const customerBox = await customer.boundingBox();
        expect(customerBox!.width).toBeGreaterThanOrEqual(200);
      }
    }
    await page.screenshot({ path: resolve(screenshots, `pos-${viewport.width}x${viewport.height}.png`) });

    if (viewport.width <= 720) {
      await page.goto("/items");
      await expect(page.locator(".items-table tbody tr").first()).toBeVisible();
      const categoryFilter = page.locator(".items-table thead").getByLabel("Filter by Category", { exact: true });
      const brandFilter = page.locator(".items-table thead").getByLabel("Filter by Brand", { exact: true });
      await expect(categoryFilter).toBeVisible();
      await expect(brandFilter).toBeVisible();
      const sheetScroll = page.locator(".items-table").locator("xpath=..");
      const sheetSize = await sheetScroll.evaluate(element => ({ client: element.clientWidth, scroll: element.scrollWidth }));
      expect(sheetSize.scroll).toBeGreaterThan(sheetSize.client);
      const stickyTitle = page.locator(".item-catalog > .panel-title");
      const header = page.locator(".pilot-sidebar");
      await page.evaluate(() => window.scrollTo(0, 900));
      const stickyBox = await stickyTitle.boundingBox();
      const headerBox = await header.boundingBox();
      expect(stickyBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height - 1);
      const firstCard = page.locator(".items-table tbody tr").first();
      await firstCard.scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(screenshots, `items-${viewport.width}x${viewport.height}.png`) });
      const checkboxBox = await firstCard.locator(".item-select-cell input").boundingBox();
      const categoryBox = await firstCard.locator('td[data-label="Category"]').boundingBox();
      const overlap = checkboxBox!.x + checkboxBox!.width > categoryBox!.x && checkboxBox!.x < categoryBox!.x + categoryBox!.width && checkboxBox!.y + checkboxBox!.height > categoryBox!.y && checkboxBox!.y < categoryBox!.y + categoryBox!.height;
      const tableLayout = await page.locator(".items-table").evaluate(element => ({ table: element.getBoundingClientRect().toJSON(), tableMin: getComputedStyle(element).minWidth, card: element.querySelector("tbody tr")?.getBoundingClientRect().toJSON(), title: element.querySelector("td.item-card-name")?.getBoundingClientRect().toJSON() }));
      expect(overlap, JSON.stringify({ checkboxBox, categoryBox, tableLayout })).toBeFalsy();
      const rowSurface = await firstCard.evaluate(element => ({ shadow: getComputedStyle(element).boxShadow, radius: getComputedStyle(element).borderRadius }));
      expect(rowSurface.shadow).toBe("none");
      expect(rowSurface.radius).toBe("0px");
      expect(await categoryFilter.locator("option").count()).toBeGreaterThan(1);
      await categoryFilter.selectOption({ index: 1 });
      await expect(page.locator(".items-table tbody tr").first()).toBeVisible();
      await categoryFilter.selectOption("");
      await expect(brandFilter.locator("option").first()).toHaveText("All brands");

      await page.goto("/reports");
      const reportSelector = page.locator('select[aria-label="Report type"]');
      await expect(reportSelector).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Report type" })).toBeHidden();
      await reportSelector.selectOption("Stock");
      await expect(page.getByText("Current stock lines", { exact: true })).toBeVisible();
      await expect(page.locator(".report-cards")).toBeHidden();
      await expect(page.locator(".report-table-desktop")).toBeVisible();
      await page.screenshot({ path: resolve(screenshots, `reports-${viewport.width}x${viewport.height}.png`) });

      await page.goto("/sales");
      await expect(page.getByLabel("From date", { exact: true })).toBeVisible();
      await expect(page.getByLabel("To date", { exact: true })).toBeVisible();
      await expect(page.locator(".history-section#sales .table-scroll")).toBeVisible();
      const salesBody = page.locator(".history-section#sales tbody");
      await salesBody.evaluate(body => {
        const tableBody = body as HTMLTableSectionElement;
        if (tableBody.querySelector("tr")) return;
        const row = tableBody.insertRow();
        for (const [label, value] of [["Invoice", "INV-RESPONSIVE"], ["Date", "Today"], ["Total", "₹12,499.50"], ["Receipt", "View receipt"]]) {
          const cell = row.insertCell();
          cell.dataset.label = label;
          cell.textContent = value;
        }
      });
      const totalCells = page.locator('.history-section#sales tbody td[data-label="Total"]');
      await expect(totalCells.first()).toBeVisible();
      await page.screenshot({ path: resolve(screenshots, `sales-${viewport.width}x${viewport.height}.png`) });
    }

    if (viewport.width >= 1024 && viewport.width <= 1366) {
      await page.goto("/items");
      await expect(page.locator(".items-table tbody tr").first()).toBeVisible();
      const tableScroll = page.locator(".items-table").locator("xpath=..");
      const tableWidth = await tableScroll.evaluate(element => ({ client: element.clientWidth, scroll: element.scrollWidth }));
      expect(tableWidth.scroll).toBeLessThanOrEqual(tableWidth.client + 1);
      await page.screenshot({ path: resolve(screenshots, `items-${viewport.width}x${viewport.height}.png`) });
    }

    if (viewport.width === 320 || viewport.width === 1280 || viewport.width === 1366) {
      await page.goto("/");
      await expect(page.locator(".dashboard-card > strong").first()).toBeVisible();
      await page.locator(".dashboard-card > strong").evaluateAll(nodes => nodes.forEach(node => { node.textContent = "₹12,499,999.50"; }));
      const clippedAmounts = await page.locator(".dashboard-card > strong").evaluateAll(nodes => nodes.map(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const text = range.getBoundingClientRect();
        const card = node.parentElement!.getBoundingClientRect();
        const style = getComputedStyle(node.parentElement!);
        return { textRight: text.right, cardRight: card.right - Number.parseFloat(style.paddingRight), textLeft: text.left, cardLeft: card.left + Number.parseFloat(style.paddingLeft) };
      }).filter(box => box.textRight > box.cardRight + 1 || box.textLeft < box.cardLeft - 1));
      expect(clippedAmounts).toEqual([]);
      await page.screenshot({ path: resolve(screenshots, `dashboard-${viewport.width}x${viewport.height}.png`) });
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pos");
  await page.getByRole("button", { name: /Search items to add to bill/ }).click();
  const mobilePicker = page.getByRole("dialog", { name: "Search items to add to bill" });
  await mobilePicker.getByLabel("Search bill items").fill("Milk");
  await expect(mobilePicker.locator(".product-tile").filter({ hasText: "Milk" }).first()).toBeVisible();
  await mobilePicker.locator(".mobile-picker-sheet header").getByRole("button", { name: "Close item search" }).click();
  await page.getByRole("button", { name: "Add customer", exact: true }).click();
  const customerDialog = page.getByRole("dialog", { name: "Add customer", exact: true });
  await expect(customerDialog).toBeVisible();
  const dialogBox = await customerDialog.boundingBox();
  expect(dialogBox).not.toBeNull();
  const modalTopmost = await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest(".customer-add-dialog")), { x: dialogBox!.x + dialogBox!.width / 2, y: dialogBox!.y + dialogBox!.height / 2 });
  expect(modalTopmost).toBeTruthy();
  await page.screenshot({ path: resolve(screenshots, "pos-customer-dialog-390x844.png") });
  await customerDialog.getByRole("button", { name: "Close add customer", exact: true }).click();
  await page.getByRole("button", { name: "Open navigation menu", exact: true }).click();
  const mobileMenu = page.locator("#pilot-mobile-more");
  await expect(mobileMenu).toBeVisible();
  const menuLinkBox = await mobileMenu.getByRole("link", { name: "Items", exact: true }).boundingBox();
  expect(menuLinkBox).not.toBeNull();
  const menuTopmost = await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest("#pilot-mobile-more")), { x: menuLinkBox!.x + menuLinkBox!.width / 2, y: menuLinkBox!.y + menuLinkBox!.height / 2 });
  expect(menuTopmost).toBeTruthy();
});
