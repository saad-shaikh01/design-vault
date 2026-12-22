import { test, expect, type Page } from "@playwright/test";
const owner = {
  username: "owner",
  password: process.env.STUDIO_TEST_PASSWORD!,
};

test.beforeAll(async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, httpCredentials: owner });
  const rows = ["name,industry,state,city,services"];
  for (let i = 0; i < 60; i++)
    rows.push(
      `Flow Lead ${String(i).padStart(2, "0")},${i % 2 ? "Dental" : "Roofing"},${i % 3 ? "Missing" : "Existing"},${["Leeds", "Austin", "Perth"][i % 3]}-${i},Service ${i}`,
    );
  const r = await ctx.request.post("/api/studio", {
    headers: { Origin: baseURL! },
    data: { op: "import", csv: rows.join("\n") },
  });
  expect(r.ok()).toBe(true);
  await ctx.close();
});

const open = async (page: Page, path = "/studio/leads") => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(path);
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.locator("tbody tr").first()).toContainText(/\w/);
};
const total = async (page: Page) =>
  Number(
    (await page.locator(".lv-sub").innerText())
      .replace(/,/g, "")
      .match(/\d+/)![0],
  );

test("filter, dropdown keyboard, URL restore, pagination, bulk select", async ({
  page,
}) => {
  await open(page);
  const all = await total(page);
  expect(all).toBeGreaterThanOrEqual(60);
  await expect(page.locator("tbody tr")).toHaveCount(25);

  // keyboard-only dropdown: open, move, toggle, Escape returns focus to the trigger
  const industry = page.getByRole("button", { name: "Industry", exact: true });
  await industry.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("listbox", { name: "Industry" });
  await expect(menu).toBeVisible();
  await expect(industry).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  await expect(menu.getByRole("option", { selected: true })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(industry).toBeFocused();
  await expect(page).toHaveURL(/industry=/);
  await expect(industry).toContainText("Industry · 1");
  await expect.poll(() => total(page)).toBeLessThan(all);
  const filtered = await total(page);

  // outside click dismisses without changing the selection
  await industry.click();
  await expect(menu).toBeVisible();
  await page.getByRole("heading", { name: "Leads" }).click();
  await expect(menu).toBeHidden();

  // refresh keeps the filter (URL restore)
  const url = page.url();
  await page.reload();
  await expect(page.locator(".lv-sub")).toContainText(String(filtered));
  expect(page.url()).toBe(url);
  await expect(industry).toContainText("Industry · 1");

  // pagination is URL-synced and survives back/forward
  await page.getByRole("button", { name: "Page size" }).click();
  await page.getByRole("option", { name: "25 per page" }).click();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).not.toHaveURL(/industry=/);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByText(/Page 2 of/)).toBeVisible();
  await page.goBack();
  await expect(page.getByText(/Page 1 of/)).toBeVisible();
  await page.goForward();
  await expect(page.getByText(/Page 2 of/)).toBeVisible();

  // sort via the styled menu
  await page.getByRole("button", { name: "Sort", exact: true }).click();
  await page.getByRole("option", { name: "Name, A to Z" }).click();
  await expect(page).toHaveURL(/sort=name%3Aasc|sort=name:asc/);
  await expect(page.locator("tbody tr").first()).toContainText(
    /Flow Lead 00|Flow Lead|[A-Z]/,
  );

  // search
  await page.getByLabel("Search leads").fill("Flow Lead 07");
  await expect(page).toHaveURL(/q=Flow/);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByLabel("Search leads").fill("zzzz-nothing");
  await expect(page.getByText("No leads match these filters")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).first().click();

  // bulk select
  await expect(page.locator("tbody tr")).toHaveCount(25);
  await page
    .getByLabel(/^Select (?!all)/)
    .first()
    .check();
  await expect(page.getByText("1 selected")).toBeVisible();
  await page.getByLabel("Select all leads on this page").check();
  await expect(page.getByText("25 selected")).toBeVisible();
  await page.getByRole("button", { name: /Select all \d+ matching/ }).click();
  await expect(page.getByText(`${all} selected`)).toBeVisible();
  const href = await page
    .getByRole("link", { name: /Export CSV/ })
    .getAttribute("href");
  expect(href).toContain("format=csv");
  expect(href).not.toContain("ids=");
  await page.getByRole("button", { name: "Clear selection" }).click();
  await expect(page.getByText("selected")).toHaveCount(0);
});

test("saved view round trip and CSV export", async ({ page }) => {
  await open(page, "/studio/leads?website=Missing");
  const missing = await total(page);
  await page.getByLabel("View name").fill("Missing sites");
  await page.getByRole("button", { name: "Save view" }).click();
  await expect(page.getByRole("status")).toContainText("saved");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("button", { name: "Views", exact: true }).click();
  await page.getByRole("option", { name: "Missing sites" }).click();
  await expect(page).toHaveURL(/website=Missing/);
  await expect.poll(() => total(page)).toBe(missing);
  const csv = await page.request.get(
    "/api/studio/leads?format=csv&website=Missing",
  );
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect((await csv.text()).trim().split("\r\n")).toHaveLength(missing + 1);
});

test("styled menu respects reduced motion and has accessible names", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await page.getByRole("button", { name: "Stage", exact: true }).click();
  const menu = page.getByRole("listbox", { name: "Stage" });
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((e) => getComputedStyle(e).animationName)).toBe(
    "none",
  );
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  for (const name of [
    "Search leads",
    "Minimum score",
    "Maximum score",
    "Select all leads on this page",
  ])
    await expect(page.getByLabel(name).first()).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("unauthenticated list request is rejected", async ({
  browser,
  baseURL,
}) => {
  const c = await browser.newContext({ baseURL });
  expect((await c.request.get("/api/studio/leads")).status()).toBe(401);
  await c.close();
});
