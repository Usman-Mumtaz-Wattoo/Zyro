import { expect, test } from "@playwright/test";
test("unconfigured workspace fails closed", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Workspace registration is currently unavailable.")).toBeVisible();
  await page.goto("/workspace");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeDisabled();
});
test("welcome layout fits a phone", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Your business,/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.getByRole("button", { name: "Switch to light mode" })).toBeVisible();
});

test("saved theme loads without a client-rendered script warning", async ({ page }) => {
  const scriptWarnings: string[] = [];
  page.on("console", message => {
    if (message.text().includes("Encountered a script tag while rendering React component")) scriptWarnings.push(message.text());
  });
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => localStorage.setItem("pos_theme", "dark"));
  await page.goto("/");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.getByRole("button", { name: "Switch to light mode" })).toBeVisible();
  await page.locator('a[href="/login"]').first().click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goBack();
  await expect(page.locator("html")).toHaveClass(/dark/);
  expect(scriptWarnings).toEqual([]);
});

