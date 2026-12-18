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
  await page.getByRole("combobox", { name: "Page" }).click();
  await page.getByRole("option", { name: "/studio" }).click();
  await page.getByRole("button", { name: "390" }).click();
  await expect(
    page.frameLocator("iframe").getByRole("heading", { name: "The studio" }),
  ).toBeVisible();
  await expect(page.locator("iframe")).toHaveCSS("width", "390px");
});

test("keyboard filtering, sorting and saved designs", async ({ page }) => {
  await page.goto("/?view=draft");
  const industry = page.getByRole("combobox", { name: "Industry" });
  await industry.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(industry).toBeFocused();
  await industry.click();
  await page.getByRole("option", { name: "Coffee" }).click();
  await expect(page).toHaveURL(/industry=coffee/);
  await expect(
    page.getByRole("link", { name: "Inspect Morrow" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Inspect Folio" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Clear all" }).click();
  await page.getByRole("button", { name: "Sort by" }).click();
  await page.getByRole("menuitemradio", { name: "Name A–Z" }).click();
  await expect(page).toHaveURL(/sort=name/);
  await page.getByRole("button", { name: "Save Folio" }).click();
  await page.getByRole("button", { name: /Saved/ }).click();
  await page.reload();
  await expect(page.locator("article")).toHaveCount(1);
  await expect(page.locator("article")).toContainText("Folio");
  await page.getByRole("button", { name: "List view" }).click();
  await expect(page.getByRole("button", { name: "List view" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("/");
  await expect(page.getByRole("textbox", { name: "Search" })).toBeFocused();
});

test("Explorer dropdowns submit and restore the selected values", async ({
  page,
}) => {
  await page.goto("/explore");
  await page.getByRole("combobox", { name: "Template" }).click();
  await page.getByRole("option", { name: "Offset Press" }).click();
  await page.getByRole("combobox", { name: "Kind" }).click();
  await page.getByRole("option", { name: "Component" }).click();
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/id=AGE-001&kind=Component/);
  await expect(page.getByRole("combobox", { name: "Template" })).toContainText(
    "Offset Press",
  );
  await expect(
    page.getByText("Offset Press · Component / print"),
  ).toBeVisible();
});

test.describe("touch controls", () => {
  test.use({
    hasTouch: true,
    viewport: { width: 320, height: 920 },
    reducedMotion: "reduce",
  });
  test("filters, outside dismissal and draft command", async ({ page }) => {
    await page.goto("/?view=draft");
    await expect(
      page.getByRole("link", { name: "Client Studio" }),
    ).toBeInViewport();
    await page.getByRole("button", { name: "Filters" }).tap();
    await page.getByRole("combobox", { name: "Theme" }).tap();
    await page.getByRole("option", { name: "Dark" }).tap();
    await expect(page).toHaveURL(/theme=dark/);
    await page.getByRole("button", { name: "Voltfern actions" }).tap();
    await expect(page.getByRole("menu")).toBeVisible();
    await expect(page.getByRole("menu")).toBeFocused();
    await page.touchscreen.tap(98, 112);
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.getByRole("button", { name: "New draft" }).tap();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Industry").fill("real-estate");
    await dialog.getByLabel("Project slug").fill("aurelia");
    await expect(dialog.locator("code")).toHaveText(
      "npm run create -- --industry real-estate --slug aurelia",
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
  });
});
