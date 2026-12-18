import { test, expect } from "@playwright/test";
const root = "/preview/COO-001";
test("ingredient order follows reversible scroll, including resize and reduced motion", async ({
  page,
}) => {
  await page.goto(root);
  const layers = page.locator("[data-layer]");
  const seek = (t: number) =>
    page
      .locator("[data-motion=assembly]")
      .evaluate(
        (node, x) =>
          window.scrollTo(
            0,
            node.getBoundingClientRect().top +
              scrollY +
              x * (node.clientHeight - innerHeight),
          ),
        t,
      );
  await seek(0.4);
  await expect(layers.first()).toHaveCSS("opacity", "1");
  await expect(layers.last()).toHaveCSS("opacity", "0");
  await seek(0.99);
  await expect(layers.last()).toHaveCSS("opacity", "1");
  await seek(0);
  await expect(layers.first()).toHaveCSS("opacity", "0");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(layers.last()).toHaveCSS("opacity", "1");
  await expect(page.locator("[data-motion=assembly] > div")).toHaveCSS(
    "position",
    "static",
  );
});
test("flavor keyboard navigation, box cap, reload and download", async ({
  page,
}) => {
  await page.goto(root);
  await page.getByRole("button", { name: "Next flavor" }).press("Enter");
  await page.getByText("Meet the cookie", { exact: false }).click();
  await expect(page.getByRole("heading", { name: "Blackout" })).toBeVisible();
  await page.getByRole("button", { name: "Add to box" }).click();
  await page
    .locator("header")
    .getByText(/My box/)
    .click();
  await expect(page.locator("h1")).toContainText("1/6");
  await page.getByText("Replace with house mix").click();
  await page.reload();
  await expect(page.locator("h1")).toContainText("6/6");
  await expect(
    page.getByRole("button", { name: "Add Blackout" }),
  ).toBeDisabled();
  await page.getByLabel("Remove Blackout").click();
  await page.getByLabel("Add Golden Hour").click();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByText("Download my mix", { exact: false }).click(),
  ]);
  expect(file.suggestedFilename()).toBe("dunk-club.txt");
});
test("small touch targets and FAQ", async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 320, height: 650 },
    hasTouch: true,
  });
  await page.goto(root);
  await page.getByText("Can I mix flavors?").tap();
  await expect(page.getByText(/Yes. Pick any six/)).toBeVisible();
  await page.getByText("Use house mix").tap();
  await expect(page.locator("h1")).toContainText("6/6");
  await page.close();
});
