import { test, expect } from "@playwright/test";

const TABS = [
  "Processes",
  "Performance",
  "App history",
  "Startup apps",
  "Users",
  "Details",
  "Services",
  "Disk usage",
];

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("loads on the Processes tab by default", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "Processes" })).toBeVisible();
  await expect(page.locator(".nav-item.active")).toHaveText(/Processes/);
});

for (const label of TABS) {
  test(`can switch to the ${label} tab`, async ({ page }) => {
    await page.getByRole("button", { name: label, exact: true }).click();
    await expect(page.locator(".nav-item.active")).toHaveText(new RegExp(label));
  });
}

test("Settings shows the language options", async ({ page }) => {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "English" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "简体中文" })).toBeVisible();
});

test("switching the language to Simplified Chinese translates the UI", async ({ page }) => {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("radio", { name: "简体中文" }).click();
  await expect(page.getByRole("heading", { name: "设置" })).toBeVisible();
  await page.getByRole("button", { name: "进程", exact: true }).click();
  await expect(page.getByRole("heading", { name: "进程" })).toBeVisible();
  await expect(page.getByPlaceholder("输入名称、发布者或 PID…")).toBeVisible();
});

test("sidebar can be collapsed and expanded", async ({ page }) => {
  const sidebar = page.locator(".sidebar");
  await expect(sidebar).not.toHaveClass(/collapsed/);
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await expect(sidebar).toHaveClass(/collapsed/);
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await expect(sidebar).not.toHaveClass(/collapsed/);
});
