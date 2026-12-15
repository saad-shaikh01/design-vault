import { test, expect } from "@playwright/test";
test("library and missing routes", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Website library" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Drafts/ }).click();
  await expect(page).toHaveURL(/view=draft/);
  expect((await page.goto("/preview/UNKNOWN"))?.status()).toBe(404);
});
