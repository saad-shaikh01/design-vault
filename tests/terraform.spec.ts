import { expect, test } from "@playwright/test";
const base = "/preview/ARC-001";
const routes = ["", "/work", "/work/casa-aloe", "/work/marlow-house", "/work/sarai", "/materials", "/enquire"];

test("terraform routes load every image without overflow or errors", async ({ page }) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => r.status() >= 400 && errors.push(r.status() + " " + r.url()));
  for (const width of [320, 390, 768, 1024, 1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: width < 700 ? 780 : 1000 });
    for (const route of routes) {
      await page.goto(base + route);
      await expect(page.locator("h1").first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), route + " " + width).toBeLessThanOrEqual(0);
      const broken = await page.evaluate(async () => {
        const list = [...document.images];
        list.forEach((i) => (i.loading = "eager"));
        await Promise.all(list.map((i) => i.decode().catch(() => undefined)));
        return list.filter((i) => !i.naturalWidth).map((i) => i.src);
      });
      expect(broken).toEqual([]);
    }
  }
  expect(errors).toEqual([]);
});

test("terraform walk, plan, samples, filter and slider respond", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(base);
  const marker = page.locator("#section-walk circle").last();
  const stops = page.getByRole("navigation", { name: "Walkthrough stops" }).getByRole("button");
  await page.locator("#section-walk").scrollIntoViewIfNeeded();
  const start = await marker.getAttribute("cy");
  await stops.nth(3).click();
  await expect(stops.nth(3)).toHaveAttribute("aria-current", "step");
  expect(await marker.getAttribute("cy")).not.toBe(start);
  await stops.nth(0).click();
  await expect(stops.nth(0)).toHaveAttribute("aria-current", "step");
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await expect(page.locator("#component-floor-plan figcaption")).toContainText("Table");
  await page.getByRole("radio", { name: "Oiled oak" }).check({ force: true });
  await expect(page.locator("#section-matter")).toContainText("Joinery, ceilings, screens");
  await page.goto(base + "/work");
  await page.getByRole("button", { name: "Hospitality" }).click();
  await expect(page.locator("#section-index li")).toHaveCount(1);
  await page.goto(base + "/work/marlow-house");
  const range = page.getByRole("slider", { name: "Outside to inside" });
  await range.focus();
  await page.keyboard.press("End");
  await expect(range).toHaveValue("100");
});

test("terraform brief validates and downloads; menu closes with Escape", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto(base + "/enquire");
  const menu = page.getByRole("button", { name: "Menu" });
  await menu.click();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Choose one" })).toBeVisible();
  for (const answer of ["Villa", "I own the land", "Not sure yet", "Within a year"]) {
    await page.getByRole("radio", { name: answer, exact: true }).check({ force: true });
    await page.getByRole("button", { name: "Continue" }).click();
  }
  await page.getByLabel("Name").fill("Test Client");
  await page.getByLabel("Email").fill("client@example.com");
  await page.getByRole("button", { name: "Prepare brief" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download brief" }).click();
  expect((await download).suggestedFilename()).toBe("terraform-site-brief.txt");
});

test("terraform reduced motion shows captioned stills", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(base);
  await expect(page.locator("#section-walk figure")).toHaveCount(4);
  await expect(page.locator("#section-walk canvas")).toHaveCount(0);
});
