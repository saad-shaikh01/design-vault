import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
const owner = {
  username: "owner",
  password: process.env.STUDIO_TEST_PASSWORD!,
};
const shots = process.env.STUDIO_SHOTS;
const auth = {
  Authorization:
    "Basic " + Buffer.from("owner:" + owner.password).toString("base64"),
};
const widths = [320, 768, 1440, 1920, 2560];
let ids: string[] = [];

test.beforeAll(async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, httpCredentials: owner });
  const rows = ["name,industry,state,city,services"];
  for (let i = 0; i < 12; i++)
    rows.push(
      `P2 Lead ${String(i).padStart(2, "0")},${i % 2 ? "Dental" : "Roofing"},Missing,Town${i},Service ${i}`,
    );
  const h = { Origin: baseURL! };
  expect(
    (await ctx.request.post("/api/studio", { headers: h, data: { op: "import", csv: rows.join("\n") } })).ok(),
  ).toBe(true);
  const list = await (
    await ctx.request.get("/api/studio/leads?q=P2&size=100")
  ).json();
  ids = list.items.map((r: { id: string }) => r.id);
  // two leads with follow-ups due, one far in the future
  const post = (data: object) =>
    ctx.request.post("/api/studio/leads", { headers: h, data });
  await post({ op: "bulk", action: "follow", ids: ids.slice(0, 2), date: "2020-01-01" });
  await post({ op: "bulk", action: "follow", ids: ids.slice(2, 3), date: "2999-01-01" });
  await ctx.request.post("/api/studio/leads/" + ids[3], {
    headers: h,
    data: { op: "addTask", title: "Call the owner", due: "2020-01-02" },
  });
  await ctx.close();
});

const shot = async (page: Page, name: string) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false });
};
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test("dashboard queue, cards and one-click actions", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio");
  await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();
  const follow = page.getByRole("region", { name: "Follow-ups due" });
  await expect(follow.getByRole("link", { name: /^P2 Lead/ })).toHaveCount(2);
  await expect(page.getByRole("region", { name: "Tasks due" })).toContainText("Call the owner");
  // designed empty states for sources that arrive later
  await expect(page.getByRole("region", { name: "Send now" })).toContainText(
    "Nothing approved and due",
  );
  await expect(page.getByRole("region", { name: "Replies to answer" })).toContainText(
    "No replies waiting",
  );
  await expect(page.getByRole("region", { name: "Leads by stage" })).toContainText("New");
  await expect(page.getByRole("region", { name: "Reply rate" })).toContainText("—");
  // nav badge follows the follow-up count
  await expect(page.getByLabel(/\d+ due/)).toBeVisible();

  // one-click snooze with undo
  await follow.getByRole("button", { name: /^Snooze P2 Lead/ }).first().click();
  await expect(follow.getByRole("link", { name: /^P2 Lead/ })).toHaveCount(1);
  const toast = page.getByRole("region", { name: "Notifications" });
  await expect(toast).toContainText("follow-up moved to");
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(follow.getByRole("link", { name: /^P2 Lead/ })).toHaveCount(2);

  // task done
  const tasks = page.getByRole("region", { name: "Tasks due" });
  await tasks.getByRole("button", { name: /Mark task done/ }).click();
  await expect(tasks).toContainText("No tasks due today");

  // quick add opens the new lead
  await page.getByLabel("Business name").fill("Quick Added Bakery");
  await page.getByRole("button", { name: "Add lead" }).click();
  await page.getByRole("button", { name: "Open lead" }).click();
  await expect(page).toHaveURL(/\/studio\/leads\/[0-9a-f-]{36}/);
  await expect(page.getByRole("heading", { name: "Quick Added Bakery" })).toBeVisible();
});

test("dashboard has no overflow at 320, 768, 1440, 1920 and 2560", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: w > 1000 ? 1100 : 900 });
    for (const path of [
      "/studio",
      "/studio/leads",
      "/studio/leads?view=board",
      "/studio/leads/" + ids[0],
      "/studio/discover",
      "/studio/add",
      "/studio/analytics",
      "/studio/settings",
      "/studio/outbox",
    ]) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect(await overflow(page), `${path} at ${w}`).toBeLessThanOrEqual(0);
      if (path === "/studio" || path.startsWith("/studio/leads/"))
        await shot(page, `${path.replace(/[/?=]/g, "_")}-${w}`);
      if (path === "/studio/leads?view=board") await shot(page, `board-${w}`);
    }
  }
});

test("lead workspace: tabs, tasks, tags, notes and timeline", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/leads/" + ids[4]);
  await expect(page.getByRole("heading", { name: /^P2 Lead/ })).toBeVisible();
  // every previous tab is reachable and deep-linkable
  for (const tab of ["Profile", "Audit", "Website", "Pitch", "Outreach", "Project"]) {
    await page.getByRole("button", { name: tab, exact: true }).click();
    await expect(page).toHaveURL(new RegExp("tab=" + tab.toLowerCase()));
  }
  await page.goto("/studio/leads/" + ids[4] + "?tab=website");
  await expect(page.getByRole("button", { name: "Website", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // tasks
  await page.getByLabel("Task", { exact: true }).fill("Prepare quote");
  await page.getByLabel("Task due date").fill("2030-05-01");
  await page.getByRole("button", { name: "Add", exact: true }).first().click();
  const task = page.getByRole("checkbox", { name: "Prepare quote" });
  await expect(task).toBeVisible();
  await task.click();
  await expect(task).toBeChecked();
  // tags
  await page.getByLabel("New tag").fill("vip");
  await page.getByLabel("New tag").press("Enter");
  await expect(page.getByRole("button", { name: "Remove tag vip" })).toBeVisible();
  // notes show on the timeline together with task and tag events
  await page.getByLabel("Private note").fill("Asked for a callback on Friday");
  await page.getByRole("button", { name: "Add note" }).click();
  const timeline = page.getByRole("list", { name: "History" });
  await expect(timeline).toContainText("Asked for a callback on Friday");
  await expect(timeline).toContainText("Task done · Prepare quote");
  await expect(timeline).toContainText("Tags · vip");
  // tag is searchable in the list
  await page.goto("/studio/leads?tag=vip");
  await expect(page.getByRole("link", { name: ids[4] ? /P2 Lead/ : "" })).toHaveCount(1);
});

test("lead workspace dialogs: delete asks first, Escape cancels", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/leads/" + ids[5] + "?tab=profile");
  await page.getByRole("button", { name: "Delete record" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete this lead?" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Delete record" })).toBeFocused();
  // outside click cancels too
  await page.getByRole("button", { name: "Delete record" }).click();
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(150); // the dialog library arms outside-click dismissal on the next tick
  await page.mouse.click(5, 5);
  await expect(dialog).toBeHidden();
});

test("board: counts, drag between stages with undo, move menu by keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/leads?view=board&q=P2");
  const col = (s: string) => page.getByRole("region", { name: new RegExp("^" + s + ",") });
  await expect(col("New")).toBeVisible();
  const count = async (s: string) =>
    Number(
      (await col(s).getByRole("heading").locator("xpath=following-sibling::span").innerText()).trim(),
    );
  await expect.poll(() => count("New")).toBeGreaterThanOrEqual(10);
  const newBefore = await count("New");
  const qualBefore = await count("Qualified");

  // pointer drag by the grip
  const card = col("New").getByRole("listitem").filter({ hasText: "P2 Lead 06" });
  const grip = card.locator(".bd-grip");
  await card.scrollIntoViewIfNeeded();
  const g = (await grip.boundingBox())!;
  const t = (await col("Qualified").boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + 40, g.y + 10, { steps: 4 });
  // columns stretch to the board height, so any point of the lane inside the viewport is a drop zone
  await page.mouse.move(t.x + t.width / 2, 500, { steps: 12 });
  await shot(page, "board-dragging");
  await expect(col("Qualified")).toHaveAttribute("data-over", "true");
  await page.mouse.up();
  await expect.poll(() => count("Qualified")).toBe(qualBefore + 1);
  expect(await count("New")).toBe(newBefore - 1);
  const toast = page.getByRole("region", { name: "Notifications" });
  await expect(toast).toContainText("moved to Qualified");
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => count("Qualified")).toBe(qualBefore);
  await expect.poll(() => count("New")).toBe(newBefore);

  // keyboard: Move menu, Escape, then select
  const move = col("New").getByRole("button", { name: /^Move P2 Lead 07 to stage/ });
  await move.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("listbox", { name: /^Move P2 Lead 07/ });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(move).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("option", { name: "Interested" }).click();
  await expect.poll(() => count("Interested")).toBeGreaterThanOrEqual(1);
  await expect(col("Interested")).toContainText("P2 Lead 07");
  // persisted
  await page.reload();
  await expect(col("Interested")).toContainText("P2 Lead 07");
  await page.goto("/studio/leads?q=P2+Lead+07");
  await expect(page.getByRole("cell", { name: "Interested" })).toBeVisible();
});

test("bulk actions: set stage with undo, add tag, suppress needs a counted confirm", async ({
  page,
}) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/leads?q=P2+Lead+0");
  await expect(page.locator("tbody tr").first()).toContainText("P2 Lead");
  await page.getByLabel("Select P2 Lead 00").check();
  await page.getByLabel("Select P2 Lead 01").check();
  await page.getByLabel("Select P2 Lead 02").check();
  await expect(page.getByText("3 selected")).toBeVisible();
  // set stage
  await page.getByRole("button", { name: "Set stage" }).click();
  await page.getByRole("option", { name: "Meeting" }).click();
  const toast = page.getByRole("region", { name: "Notifications" });
  await expect(toast).toContainText("3 leads moved to Meeting");
  await page.goto("/studio/leads?stage=Meeting&q=P2");
  await expect(page.getByText("3 leads")).toBeVisible();
  await page.getByLabel("Select P2 Lead 00").check();
  await page.getByLabel("Select P2 Lead 01").check();
  await page.getByRole("button", { name: "Set stage" }).click();
  await page.getByRole("option", { name: "Qualified" }).click();
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(toast).toContainText("Restored 2 leads");
  // tag
  await page.getByLabel("Select P2 Lead 00").check();
  await page.getByRole("button", { name: "Add tag" }).click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Tag" }).fill("spring");
  await page.getByRole("dialog").getByRole("button", { name: "Add tag" }).click();
  await expect(toast).toContainText("Tag “spring” added to 1 lead");
  await page.goto("/studio/leads?tag=spring");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  // suppress: dialog states the count, Cancel changes nothing
  await page.getByLabel("Select P2 Lead 00").check();
  await page.getByRole("button", { name: "Suppress", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Suppress 1 lead?");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("Select P2 Lead 00")).toBeChecked();
  await page.getByRole("button", { name: "Suppress", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Suppress 1 lead" }).click();
  await expect(toast).toContainText("1 lead suppressed");
  await expect(page.getByText("Suppressed").first()).toBeVisible();
});

test("column picker persists and names link to the workspace", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/leads?q=P2+Lead+03");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.getByRole("columnheader", { name: "City" })).toHaveCount(0);
  await page.getByRole("button", { name: "Columns", exact: true }).click();
  await page.getByRole("option", { name: "City" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("columnheader", { name: "City" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("columnheader", { name: "City" })).toBeVisible();
  await page.getByRole("link", { name: "P2 Lead 03" }).click();
  await expect(page).toHaveURL(/\/studio\/leads\/[0-9a-f-]{36}/);
  await page.evaluate(() => localStorage.removeItem("studio.leads.columns"));
});

test("reduced motion: toasts, dialogs and menus do not animate", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/leads/" + ids[6] + "?tab=profile");
  await page.getByRole("button", { name: "Delete record" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((e) => getComputedStyle(e).animationName)).toBe("none");
  await page.keyboard.press("Escape");
  await page.goto("/studio");
  const row = page.locator(".dq-row").first();
  await expect(row).toBeVisible();
  expect(await row.evaluate((e) => getComputedStyle(e).animationName)).toBe("none");
});

test("touch: board Move menu works without dragging", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({
    baseURL,
    httpCredentials: owner,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  const page = await ctx.newPage();
  await page.goto("/studio/leads?view=board&q=P2+Lead+08");
  const move = page.getByRole("button", { name: /^Move P2 Lead 08 to stage/ });
  await move.tap();
  await page.getByRole("option", { name: "Proposal" }).tap();
  await expect(page.getByRole("region", { name: /^Proposal,/ })).toContainText("P2 Lead 08");
  await ctx.close();
});

test("new endpoints require the owner login", async ({ browser, baseURL }) => {
  const c = await browser.newContext({ baseURL });
  expect((await c.request.get("/api/studio/dashboard")).status()).toBe(401);
  expect((await c.request.get("/api/studio/leads/" + ids[0])).status()).toBe(401);
  expect((await c.request.get("/studio")).status()).toBe(401);
  await c.close();
  const ok = await (
    await (await browser.newContext({ baseURL })).request.get("/api/studio/dashboard", { headers: auth })
  ).json();
  expect(ok.queue).toBeDefined();
});
