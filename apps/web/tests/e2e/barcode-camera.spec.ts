import { chromium, expect, test } from "@playwright/test";
import JsBarcode from "jsbarcode";
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("camera reads a barcode into the item form using a simulated video device", async () => {
  test.setTimeout(90000);
  const directory = mkdtempSync(join(tmpdir(), "pilot-camera-test-"));
  const fixture = join(directory, "barcode.y4m");
  const code = "8901000000028";
  const encoded: { encodings?: { data: string }[] } = {};
  JsBarcode(encoded, code, { format: "CODE128", margin: 0 });
  const bits = `000000000000${encoded.encodings!.map(item => item.data).join("")}000000000000`;
  const width = 640, height = 480, scale = 3;
  const luma = Buffer.alloc(width * height, 255);
  const start = Math.floor((width - bits.length * scale) / 2);
  for (let y = 150; y < 330; y++) for (let x = 0; x < bits.length * scale; x++) {
    if (bits[Math.floor(x / scale)] === "1") luma[y * width + start + x] = 0;
  }
  const chroma = Buffer.alloc(width * height / 2, 128);
  writeFileSync(fixture, Buffer.concat([Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\n`), Buffer.from("FRAME\n"), luma, chroma]));
  const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${fixture}`] });
  try {
    const context = await browser.newContext({ permissions: ["camera"], viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto("http://localhost:3000/login");
    await page.getByLabel("Username or email", { exact: true }).fill("admin@example.test");
    await page.getByLabel("Password", { exact: true }).fill("ChangeMe123!");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/pos$/);
    await page.goto("http://localhost:3000/items");
    await page.getByRole("button", { name: "Add item", exact: true }).click();
    const item = page.getByRole("dialog", { name: "Item details" });
    await item.getByRole("button", { name: "Camera", exact: true }).click();
    await expect(item.getByLabel("Barcode", { exact: true })).toHaveValue(code, { timeout: 30000 });
    await expect(page.getByRole("dialog", { name: "Scan barcode with camera" })).toHaveCount(0);
    await item.getByRole("button", { name: "Close", exact: true }).click();
    await page.goto("http://localhost:3000/pos");
    await page.getByRole("button", { name: /Search items to add to bill/ }).click();
    const picker = page.getByRole("dialog", { name: "Search items to add to bill" });
    await picker.getByRole("button", { name: "Scan with camera" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Milk 1L added to the bill" })).toBeVisible({ timeout: 30000 });
    await expect(picker.getByRole("button", { name: /Done · 1 item/ })).toBeVisible();
    await context.close();
  } finally {
    await browser.close();
    unlinkSync(fixture);
    rmdirSync(directory);
  }
});
