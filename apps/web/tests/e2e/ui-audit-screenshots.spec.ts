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
  await page.getByLabel("Email", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/pos$/);

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto("/pos");
    const search = page.getByRole("textbox", { name: "Scan barcode or search product" });
    await search.fill("MILK-1L");
    const product = page.getByRole("button", { name: /Milk/ }).first();
    await expect(product).toBeVisible();
    await product.click();
    await page.screenshot({ path: resolve(output, `pos-${viewport.width}x${viewport.height}.png`), fullPage: true });
    await expect.poll(() => page.locator("body").evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(15);
    const inputFontSize = await page.locator("input:not([type=checkbox]):not([type=radio]):not([type=file])").first().evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize));
    expect(inputFontSize, `touch input font size at ${viewport.width}px`).toBeGreaterThanOrEqual(viewport.width <= 720 ? 16 : 14);
    const shortButtons = await page.locator("button:visible").evaluateAll(elements => elements.map(element => ({ element, height: element.getBoundingClientRect().height })).filter(({ height }) => height > 0 && height < 43.9).map(({ element, height }) => ({ text: element.textContent?.trim(), label: element.getAttribute("aria-label"), className: element.className, height })));
    expect(shortButtons, `button touch targets under 44px at ${viewport.width}px`).toEqual([]);

    for (const route of ["/items", "/reports"]) {
      await page.goto(route);
      if (route === "/items") await expect(page.locator(".item-loading-state")).toBeHidden();
      if (route === "/reports") {
        await expect(page.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
        if (viewport.width <= 720) await expect(page.locator(".report-cards")).toBeVisible();
        await page.waitForTimeout(500);
      }
      const shortButtons = await page.locator("button:visible").evaluateAll(elements => elements.filter(element => element.getBoundingClientRect().height < 43.9).map(element => ({ text: element.textContent?.trim(), height: element.getBoundingClientRect().height })));
      expect(shortButtons, `${route} button touch targets under 44px at ${viewport.width}px`).toEqual([]);
      await page.screenshot({ path: resolve(output, `${route.slice(1)}-${viewport.width}x${viewport.height}.png`), fullPage: true });
    }
  }
});
