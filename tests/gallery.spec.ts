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
test("inspect component and open its host page", async ({ page }) => {
  await page.goto("/explore?id=AGE-001&kind=Component");
  await page.getByText("Offset Press · Component / print").click();
  await expect(page.locator("pre")).toContainText("function Print");
  await page.goto("/template/AGE-001");
  await page.getByLabel("Page", { exact: true }).selectOption("/studio");
  await page.getByRole("button", { name: "390" }).click();
  await expect(
    page.frameLocator("iframe").getByRole("heading", { name: "The studio" }),
  ).toBeVisible();
  await expect(page.locator("iframe")).toHaveCSS("width", "390px");
});
