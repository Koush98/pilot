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
    if (await product.count()) await search.press("Enter");
    await page.screenshot({ path: resolve(output, `pos-${viewport.width}x${viewport.height}.png`), fullPage: true });

    for (const route of ["/items", "/reports"]) {
      await page.goto(route);
      if (route === "/reports") console.log("report layout", viewport, await page.locator(".report-tabs").evaluate(element => ({ display: getComputedStyle(element).display, direction: getComputedStyle(element).flexDirection, width: element.getBoundingClientRect().width, scroll: element.scrollWidth })));
      await page.screenshot({ path: resolve(output, `${route.slice(1)}-${viewport.width}x${viewport.height}.png`), fullPage: true });
    }
  }
});
