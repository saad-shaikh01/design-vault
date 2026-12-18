import { test, expect } from "@playwright/test";
const root = "/preview/COF-001";
test("ritual follows scroll and restores the opening", async ({ page }) => {
  await page.goto(root);
  await expect(page.locator("#ritual")).toHaveAttribute("data-ready", "true");
  const active = page.locator("#ritual [aria-hidden=false] small");
  await expect(active).toContainText("The ritual");
  await page.evaluate(() => window.scrollTo(0, window.innerHeight * 2.15));
  await expect(active).toContainText("The bloom");
  await page.keyboard.press("Home");
  await expect(active).toContainText("The ritual");
});
test("roast selection reaches a persistent bag", async ({ page }) => {
  await page.goto(root + "/shop");
  await page.getByRole("button", { name: "Medium" }).click();
  await page.getByRole("link", { name: /Noon/ }).click();
  await page.getByRole("button", { name: /Add 250/ }).click();
  await page.getByRole("link", { name: /1 in bag/ }).click();
  await expect(page.getByRole("heading", { name: /Total/ })).toContainText(
    "$24",
  );
  await page.getByLabel("Remove one Noon").click();
  await expect(page.getByText("Your bag is empty.")).toBeVisible();
});

for (const mode of ["touch", "touch then wheel"]) {
  test(
    mode + " scroll, menu dismissal and history",
    async ({ browser, baseURL }) => {
      const page = await browser.newPage({
        baseURL,
        hasTouch: true,
        viewport: { width: 390, height: 844 },
      });
      await page.goto(root);
      await expect(page.locator("[data-ready]")).toBeVisible();
      const open = page.getByLabel("Open navigation");
      await open.tap();
      const menu = page.locator("nav:popover-open");
      await expect(menu).toBeVisible();
      await page.touchscreen.tap(180, 580);
      await expect(menu).toHaveCount(0);
      await open.press("Enter");
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      const cd = await page.context().newCDPSession(page);
      const point = (y: number) => [{ x: 185, y }];
      const swipe = async () => {
        await cd.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: point(680),
        });
        for (let y = 660; y > 210; y -= 25)
          await cd.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: point(y),
          });
        await cd.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
      };
      const scrollEnd = await page.evaluateHandle(() => ({
        settled: new Promise<void>((resolve) =>
          document.addEventListener("scrollend", () => resolve(), {
            once: true,
          }),
        ),
      }));
      await swipe();
      await expect
        .poll(() => page.evaluate(() => scrollY))
        .toBeGreaterThan(100);
      if (mode === "touch then wheel") {
        await scrollEnd.evaluate(({ settled }) => settled);
        await page.mouse.wheel(0, 4000);
      } else {
        // Stay on touch input. Chromium can drop wheel events during touch inertia.
        const finale = page.locator('[data-chapter="4"]');
        for (
          let i = 0;
          i < 8 && (await finale.getAttribute("aria-hidden")) === "true";
          i++
        ) {
          await swipe();
          await page.evaluate(
            () =>
              new Promise<void>((resolve) =>
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => resolve()),
                ),
              ),
          );
        }
      }
      await expect(page.locator('[data-chapter="4"]')).toHaveAttribute(
        "aria-hidden",
        "false",
      );
      await page.locator('[data-chapter="4"] a').click();
      await expect(page.locator("#collection")).toBeVisible();
      await page.goBack();
      await expect(page.locator('[data-chapter="4"]')).toHaveAttribute(
        "aria-hidden",
        "false",
      );
      await page.close();
    },
  );
}
