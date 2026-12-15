import { test, expect } from "@playwright/test";
test("Folio campaign navigation and local brief", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/preview/DMA-001");
  await page.getByRole("button", { name: "Next project" }).press("Enter");
  await page.getByRole("link", { name: /Tone — Email/ }).click();
  await expect(
    page.getByRole("heading", { name: "A second listen." }),
  ).toBeVisible();
  await page.getByText("Next campaign", { exact: false }).click();
  await expect(page).toHaveURL(/work\/sola$/);
  await page.getByText("Start a project", { exact: false }).click();
  await page.getByLabel("Brand").fill("Example");
  await page.getByLabel("Campaign goal").fill("Grow repeat orders");
  await page.getByRole("button", { name: /Prepare brief/ }).click();
  await expect(page.locator("pre")).toContainText("Grow repeat orders");
  const download = page.waitForEvent("download");
  await page.getByText(/Download brief/).click();
  expect((await download).suggestedFilename()).toBe("folio-brief.txt");
});

test("Folio homepage planner, FAQ and enquiry", async ({ page }) => {
  await page.goto("/preview/DMA-001");
  await expect(page.locator("main section")).toHaveCount(8);
  await expect(page.locator("output")).toHaveText("250 first orders");
  await page
    .getByRole("slider", { name: /Monthly ad spend/ })
    .press("ArrowRight");
  await expect(page.locator("output")).toHaveText("262 first orders");
  await page.getByRole("slider", { name: /Target cost/ }).press("ArrowRight");
  await expect(page.locator("output")).toHaveText("233 first orders");
  await page.getByText("Who owns the ad accounts?").click();
  await expect(page.getByText(/Your team keeps ownership/)).toBeVisible();
  await page.getByRole("link", { name: /Build a project brief/ }).click();
  await expect(page).toHaveURL(/DMA-001\/contact$/);
});

for (const mode of ["no-preference", "reduce"] as const) {
  test(
    "Folio carousel and disclosures with motion " + mode,
    async ({ page }) => {
      await page.emulateMedia({ reducedMotion: mode });
      await page.setViewportSize({
        width: mode === "reduce" ? 390 : 1440,
        height: 900,
      });
      await page.goto("/preview/DMA-001");
      const cover = page.locator("#component-cover");
      const first = cover.locator("img").first();
      const next = page.getByRole("button", { name: "Next project" });
      await expect(first).toHaveCSS(
        "transition-duration",
        mode === "reduce" ? "0s" : "0.42s, 0.6s",
      );
      await next.press("Enter");
      await expect(cover).toHaveAttribute("href", /tone$/);
      await expect(cover.getByRole("img")).toHaveCount(1);
      await expect(first).toHaveCSS("opacity", "0");
      await next.press("Enter");
      await next.press("Enter");
      await page
        .getByRole("button", { name: "Previous project" })
        .press("Enter");
      await expect(first).toHaveCSS("opacity", "1");
      const summary = page.locator("summary").first();
      await summary.press("Enter");
      await expect(page.locator("details").first()).toHaveAttribute("open", "");
      await summary.press("Enter");
      await expect(page.locator("details").first()).not.toHaveAttribute(
        "open",
        "",
      );
      if (mode === "reduce")
        expect(await page.evaluate(() => document.getAnimations().length)).toBe(
          0,
        );
    },
  );
}
