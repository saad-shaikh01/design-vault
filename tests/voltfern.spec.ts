import { test, expect } from "@playwright/test";
const home = "/preview/ELE-001";
test("Voltfern keyboard shopping journey", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto(home);
  await page.getByRole("link", { name: "Audio", exact: true }).press("Enter");
  await expect(page.locator("article")).toHaveCount(3);
  await page.getByRole("combobox").click();
  await page.getByRole("option", { name: "Lowest price" }).click();
  await expect(page.locator("article").first()).toContainText("Dew");
  await page.getByRole("searchbox").fill("Canopy");
  await page.getByLabel("Save Canopy").press("Space");
  await page.getByLabel("Saved items").click();
  await expect(page.locator("article")).toHaveCount(1);
  await page.locator("article a").click();
  await page.getByRole("button", { name: "Add to bag" }).click();
  await page.getByText(/in bag · Review/).click();
  await page.getByLabel("Increase Canopy").click();
  await expect(page.getByText("$498 before tax")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByText("Download list").click();
  expect((await download).suggestedFilename()).toBe("voltfern.txt");
  await page.getByLabel("Decrease Canopy").click({ clickCount: 2 });
  await expect(page.getByText(/bag is empty/)).toBeVisible();
  await page.getByText("Compare", { exact: true }).click();
  await page.getByRole("button", { name: "Watches" }).click();
  await expect(page.locator("article")).toHaveCount(2);
  await page.getByText("Care", { exact: true }).click();
  await page.getByText("Slow charging").press("Enter");
  await expect(page.getByText(/Check the wattage/)).toBeVisible();
});
test("Voltfern entrance and category focus respect motion preferences", async ({
  page,
}) => {
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    await page.emulateMedia({ reducedMotion });
    await page.goto(home);
    const em = page.locator("h1 em");
    expect(
      await em.evaluate((el) => getComputedStyle(el).animationName !== "none"),
    ).toBe(reducedMotion === "no-preference");
    const tile = page.locator("[data-section=departments] a").nth(1);
    await page.keyboard.press("Tab");
    await tile.focus();
    await page.waitForTimeout(450);
    expect(
      await tile
        .locator("span")
        .evaluate((el) => getComputedStyle(el).transform !== "none"),
    ).toBe(reducedMotion === "no-preference");
  }
});
test("Sort menu dismissal, keyboard selection and filtered results", async ({
  page,
}) => {
  await page.goto(home + "/shop");
  const sort = page.getByRole("combobox");
  await sort.press("Enter");
  await sort.press("End");
  await sort.press("Escape");
  await expect(sort).toHaveText("Featured");
  await sort.click();
  await page.getByRole("searchbox").click();
  await expect(sort).toHaveAttribute("aria-expanded", "false");
  await sort.press("End");
  await sort.press("Enter");
  await expect(sort).toHaveText("Highest price");
  await expect(sort).toBeFocused();
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    await page.emulateMedia({ reducedMotion });
    await page
      .getByRole("button", {
        name: reducedMotion === "reduce" ? "Gaming" : "Audio",
        exact: true,
      })
      .click();
    await expect(page.locator("article")).toHaveCount(
      reducedMotion === "reduce" ? 2 : 3,
    );
    expect(
      await page
        .locator("article")
        .first()
        .evaluate((el) => getComputedStyle(el).animationName !== "none"),
    ).toBe(reducedMotion === "no-preference");
  }
});
test("Desktop artwork spans the viewport independently of the copy", async ({
  page,
}) => {
  await page.goto(home);
  for (const width of [1024, 1440, 1905, 1920, 2560]) {
    await page.setViewportSize({ width, height: 970 });
    const stage = page.locator("[data-section=hero] > div").first();
    await expect(stage).toHaveCSS("position", "absolute");
    const rect = await stage.boundingBox();
    expect(rect?.width).toBe(width);
    expect(Math.abs(rect!.x)).toBeLessThan(1);
  }
});
