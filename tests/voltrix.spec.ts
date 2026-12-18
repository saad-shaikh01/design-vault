import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const root = "/preview/MOT-001";
test("launch seeks in both directions and resolves to the final speed under reduced motion", async ({
  page,
}) => {
  await page.goto(root);
  const launch = page.locator("[data-motion=launch]");
  const seek = (p: number) =>
    launch.evaluate(
      (node, p) =>
        scrollTo(
          0,
          node.getBoundingClientRect().top +
            scrollY +
            (node.clientHeight - innerHeight) * p,
        ),
      p,
    );
  await seek(0.95);
  await expect(launch).toContainText("60 mph");
  await seek(0.2);
  await expect(launch).toContainText("13 mph");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(launch).toContainText("60 mph");
  await page.getByLabel("Front brakes").click();
  await expect(
    page.getByRole("heading", { name: "Front brakes" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Highway" }).click();
  await expect(page.getByText(/92 mi/)).toBeVisible();
});
test("configure and save a European build", async ({ page }) => {
  await page.goto(root + "/configure");
  await page.getByText("Ember", { exact: true }).click();
  await page.getByText(/EU · CCS2/).click();
  await page.getByRole("checkbox").check();
  const file = page.waitForEvent("download");
  await page.getByText("Download build").click();
  const text = readFileSync(await (await file).path(), "utf8");
  expect(text).toContain("Ember");
  expect(text).toContain("€28,450");
});
test("range, units and ride maps support keyboard input", async ({ page }) => {
  await page.goto(root + "/range");
  await page.getByRole("slider").press("End");
  await page.getByText("km", { exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("203 km");
  await page.goto(root + "/engineering");
  await page.getByRole("slider").press("End");
  await page.getByText("Rain", { exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "133 Nm" })).toBeVisible();
});
test.describe("touch menu", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  test("dismissal and product views", async ({ page }) => {
    await page.goto(root);
    const menu = page.getByLabel("Open menu");
    await menu.tap();
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await menu.tap();
    await page.touchscreen.tap(140, 600);
    await expect(menu).toBeVisible();
    await page.getByLabel("Next view").tap();
    await expect(page.locator("[data-shot]")).toHaveAttribute("data-shot", "1");
    await menu.tap();
    await page.locator("header").getByText("Specifications").tap();
    await expect(page).toHaveURL(/specifications$/);
    await page.goBack();
    await expect(menu).toBeVisible();
  });
});
