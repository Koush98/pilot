import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("mobile attendance keeps workers visible when payroll fails and supports owner punches", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const auth = await request.post("http://localhost:5088/api/v1/auth/login", { data: { email: "admin@example.test", password: "ChangeMe123!" } });
  expect(auth.ok()).toBeTruthy();
  const { accessToken } = await auth.json();
  const headers = { Authorization: `Bearer ${accessToken}` };
  const bootstrap = await (await request.get("http://localhost:5088/api/v1/tenancy/bootstrap", { headers })).json();
  const workerName = `Mobile Worker ${Date.now()}`;
  const created = await request.post("http://localhost:5088/api/v1/people/employees", { headers, data: {
    clientGeneratedId: randomUUID(), fields: { code: `W${Date.now()}`, displayName: workerName, locationId: bootstrap.locationId,
      jobTitle: "Cashier", address: "", monthlySalary: 0, joinedOn: "2020-01-01", isActive: true }, username: null, password: null, roleIds: null
  } });
  expect(created.ok(), await created.text()).toBeTruthy();
  await page.route("**/api/v1/people/pay-slips?*", route => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Payroll unavailable" }) }));
  await page.goto("/login");
  await page.getByLabel("Username or email", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill("ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/pos$/);
  await page.goto("/attendance");
  const register = page.getByRole("region", { name: "Attendance register; scroll for more columns" });
  await expect(register.getByText(workerName)).toBeVisible();
  expect(await register.evaluate(element => element.scrollWidth > element.clientWidth)).toBeTruthy();
  await register.evaluate(element => { element.scrollLeft = element.scrollWidth; });
  await expect.poll(() => register.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await expect(page.getByText("All times use Asia/Kolkata (IST).", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Enable my attendance" }).click();
  await expect(page.getByRole("button", { name: "Check in", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Check in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start break" })).toBeVisible();
  await page.getByRole("button", { name: "Start break" }).click();
  await expect(page.getByRole("button", { name: "End break" })).toBeVisible();
  await page.getByRole("button", { name: "End break" }).click();
  await expect(page.getByRole("button", { name: "Check out" })).toBeVisible();
  await page.getByRole("button", { name: "Check out" }).click();
  await expect(page.getByText("Done for today")).toBeVisible();
  await page.getByRole("button", { name: "Pay slips", exact: true }).click();
  await expect(page.getByText(/Payroll unavailable|Pay slips could not be loaded|503/)).toBeVisible();
  await page.goto("/workers");
  const workers = page.getByRole("region", { name: /Worker register/ });
  await expect(workers.getByText(workerName)).toBeVisible();
  expect(await workers.evaluate(element => element.scrollWidth > element.clientWidth)).toBeTruthy();
  await workers.evaluate(element => { element.scrollLeft = element.scrollWidth; });
  await expect.poll(() => workers.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
});
