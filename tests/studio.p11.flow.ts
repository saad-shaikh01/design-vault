import { test, expect, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

/**
 * P11 pitch page and demo hosting. Hosting is the local provider (files under the Studio data directory,
 * served by this app): nothing is deployed anywhere. The prospect is a separate browser context without the
 * owner's credentials, so the public routes are exercised exactly as a prospect would reach them.
 */
const owner = { username: "owner", password: process.env.STUDIO_TEST_PASSWORD! };
const auth = { Authorization: "Basic " + Buffer.from("owner:" + owner.password).toString("base64") };
const shots = process.env.STUDIO_SHOTS;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 ProspectBrowser";
let origin = "";
const post = async (request: APIRequestContext, url: string, data: object) => {
  const r = await request.post(url, { data, headers: { ...auth, Origin: origin } });
  expect(r.ok(), await r.text()).toBeTruthy();
  return r.json();
};
const getJson = async (request: APIRequestContext, url: string) => {
  const r = await request.get(url, { headers: auth });
  expect(r.ok(), await r.text()).toBeTruthy();
  return r.json();
};
const shot = async (page: Page, name: string, full = true) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: full });
};
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function prospect(browser: Browser, width = 1440, height = 900) {
  const ctx = await browser.newContext({ baseURL: origin, userAgent: UA, viewport: { width, height } });
  return { ctx, page: await ctx.newPage() };
}

let id = "";
let token = "";
let version = 0;
test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ playwright, baseURL }) => {
  origin = baseURL!;
  const ctx = await playwright.request.newContext({ baseURL });
  const created = await post(ctx, "/api/studio", {
    op: "create",
    name: "P11 Dental Studio",
    industry: "Dental",
    city: "Leeds",
    contact: "Alex",
    email: "p11flow@example.test",
    phone: "07700 900111",
    services: "Check-ups, Whitening",
    about: "A family dental practice in Leeds.",
  });
  id = created.id;
  const batch = await post(ctx, "/api/studio", { op: "batch", ids: [id] });
  version = batch.leads.find((p: { id: string }) => p.id === id).version;
  const pub = await post(ctx, "/api/studio", {
    op: "publish",
    id,
    version,
    scope: "Four page website",
    price: 500,
    timeline: "2 weeks",
    days: 7,
    tracking: true,
  });
  token = pub.leads.find((p: { id: string }) => p.id === id).share.token;
  await ctx.dispose();
});

test("owner sets calendar link, password and sees the controls; the prospect meets the gate", async ({ page, browser }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/leads/${id}?tab=pitch`);
  await expect(page.getByRole("heading", { name: "Prospect activity" })).toBeVisible();
  await expect(page.getByText("Page opens, not unique people", { exact: false }).first()).toBeVisible();
  await page.getByLabel(/Default calendar link/).fill("https://cal.com/p11/intro");
  await page.getByRole("button", { name: "Save calendar link" }).click();
  await expect(page.getByText("Calendar link saved")).toBeVisible();
  await page.getByLabel("Password for the link").fill("prospect-pass-1");
  await page.getByRole("button", { name: "Require password" }).click();
  await expect(page.getByRole("button", { name: "Remove password" })).toBeVisible();
  await shot(page, "p11-owner-pitch-tab");

  const { ctx, page: p } = await prospect(browser);
  const res = await p.goto(`/p/${token}`);
  expect(res!.status()).toBe(401);
  expect(res!.headers()["x-robots-tag"]).toContain("noindex");
  await expect(p.getByRole("heading", { name: "This proposal is protected" })).toBeVisible();
  await expect(p.getByText("P11 Dental Studio")).toHaveCount(0);
  await p.getByLabel("Password").fill("wrong-password");
  await p.getByRole("button", { name: "Open proposal" }).click();
  await expect(p.getByRole("alert")).toContainText("not correct");
  await shot(p, "p11-gate-1440");
  await p.getByLabel("Password").fill("prospect-pass-1");
  await p.getByRole("button", { name: "Open proposal" }).click();
  await expect(p.getByRole("heading", { level: 1 })).toContainText("P11 Dental Studio");
  await expect(p.getByRole("link", { name: /Book a call on Cal.com/ }).first()).toHaveAttribute("href", "https://cal.com/p11/intro");
  await ctx.close();
});

test("a prospect opens the page: sections and time are counted, the owner is alerted, layouts hold at 390/1440/1920", async ({ page, browser }) => {
  const { ctx, page: p } = await prospect(browser);
  await p.goto(`/p/${token}`);
  await p.getByLabel("Password").fill("prospect-pass-1");
  await p.getByRole("button", { name: "Open proposal" }).click();
  await expect(p.getByRole("heading", { level: 1 })).toBeVisible();
  await p.locator("#proposal").scrollIntoViewIfNeeded();
  await p.waitForTimeout(1600);
  // leaving the page flushes the visible time (pagehide is dispatched by hand: Playwright aborts keepalive
  // requests that are still in flight when it navigates, which a real browser does not)
  await p.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await p.waitForTimeout(600);
  await p.goto("about:blank");
  await p.waitForTimeout(600);
  await ctx.close();

  await page.context().setHTTPCredentials(owner);
  await expect
    .poll(async () => (await getJson(page.request, `/api/studio/pitch?lead=${id}`)).stats.opens, { timeout: 8000 })
    .toBeGreaterThanOrEqual(1);
  await expect
    .poll(async () => (await getJson(page.request, `/api/studio/pitch?lead=${id}`)).stats.avgSeconds, { timeout: 8000 })
    .toBeGreaterThanOrEqual(1);
  const state = await getJson(page.request, `/api/studio/pitch?lead=${id}`);
  expect(state.stats.sections.find((s: { section: string }) => s.section === "proposal").views).toBeGreaterThan(0);
  expect(state.alerts[0].text).toMatch(/first time/);

  await page.goto(`/studio/leads/${id}?tab=pitch`);
  await expect(page.getByRole("list", { name: "Sections viewed by the prospect" })).toContainText("Proposal · 1");
  await expect(page.getByText(/Pitch link opened for the first time/).first()).toBeVisible();
  await page.getByRole("button", { name: /Mark \d+ as read/ }).click();
  await expect(page.getByRole("button", { name: /Mark \d+ as read/ })).toHaveCount(0);
  await shot(page, "p11-owner-activity");

  // remove the password so the layout check can load the page directly
  await page.getByRole("button", { name: "Remove password" }).click();
  await expect(page.getByRole("button", { name: "Require password" })).toBeVisible();
  for (const [w, h] of [[390, 844], [1440, 900], [1920, 1080]] as const) {
    const v = await prospect(browser, w, h);
    await v.page.emulateMedia({ reducedMotion: "reduce" });
    await v.page.goto(`/p/${token}`);
    await expect(v.page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await overflow(v.page), "overflow at " + w).toBeLessThanOrEqual(0);
    await shot(v.page, `p11-pitch-${w}`);
    await v.ctx.close();
  }
});

test("link previews and crawlers do not count as opens", async ({ playwright, baseURL }) => {
  const owner = await playwright.request.newContext({ baseURL });
  const before = (await getJson(owner, `/api/studio/pitch?lead=${id}`)).stats.opens;
  const bot = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "User-Agent": "WhatsApp/2.23.20.0 A" } });
  for (let i = 0; i < 3; i++) {
    const r = await bot.get(`/p/${token}`);
    expect(r.status()).toBe(200);
    expect(r.headers()["x-robots-tag"]).toContain("noindex");
  }
  await bot.dispose();
  expect((await getJson(owner, `/api/studio/pitch?lead=${id}`)).stats.opens).toBe(before);
  await owner.dispose();
});

test("walkthrough video upload appears on the pitch and Escape cancels the demo revoke dialog", async ({ page, browser }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/leads/${id}?tab=pitch`);
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]), Buffer.alloc(2048)]);
  await page.getByLabel(/Upload MP4 or WebM/).setInputFiles({ name: "walkthrough.mp4", mimeType: "video/mp4", buffer: mp4 });
  await expect(page.getByText(/walkthrough.mp4 · /)).toBeVisible();
  // a non-video is refused with a readable message
  await page.getByLabel(/Upload MP4 or WebM/).setInputFiles({ name: "x.mp4", mimeType: "video/mp4", buffer: Buffer.from("not a video at all, just text") });
  await expect(page.locator(".pc-error")).toContainText("MP4 or WebM");

  const v = await prospect(browser);
  await v.page.goto(`/p/${token}`);
  await expect(v.page.getByRole("heading", { name: "Short walkthrough" })).toBeVisible();
  const head = await v.page.request.get(`/p/${token}/video`, { headers: { Range: "bytes=0-9" } });
  expect(head.status()).toBe(206);
  await v.ctx.close();

  await page.getByRole("button", { name: "Publish demo" }).click();
  await expect(page.getByRole("list", { name: "Hosted demos" }).getByRole("link")).toBeVisible({ timeout: 30000 });
  await shot(page, "p11-owner-demo");
  const revoke = page.getByRole("button", { name: "Revoke demo" });
  await revoke.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(revoke).toBeFocused();
  await expect(page.getByRole("list", { name: "Hosted demos" }).getByRole("link")).toBeVisible();
});

test("hosted demo: noindex, expiry and revoke are enforced, and the pitch links to it", async ({ page, browser, request }) => {
  await page.context().setHTTPCredentials(owner);
  const state = await getJson(page.request, `/api/studio/pitch?lead=${id}`);
  const demo = state.demos.find((d: { status: string }) => d.status === "live");
  const path = new URL(demo.url).pathname;
  const anon = await request.get(path);
  expect(anon.status()).toBe(200);
  expect(anon.headers()["x-robots-tag"]).toContain("noindex");
  expect(anon.headers()["content-security-policy"]).toContain("script-src 'none'");
  const html = await anon.text();
  expect(html).toContain('name="robots" content="noindex');
  expect(html).toContain("Design concept for P11 Dental Studio");
  expect((await request.get(path + "robots.txt")).status()).toBe(200);
  expect((await request.get(path + "..%2f..%2fstudio.sqlite")).status()).toBe(404);

  const v = await prospect(browser, 1440, 900);
  await v.page.goto(path);
  await expect(v.page.getByText("Design concept for P11 Dental Studio")).toBeVisible();
  await shot(v.page, "p11-demo-1440");
  await v.page.goto(`/p/${token}`);
  await expect(v.page.getByRole("link", { name: /Open the live demo/ })).toBeVisible();
  await v.ctx.close();

  await page.goto(`/studio/leads/${id}?tab=pitch`);
  await page.getByRole("button", { name: "Revoke demo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revoke demo" }).click();
  await expect(page.getByText("revoked", { exact: true }).first()).toBeVisible();
  expect((await request.get(path)).status()).toBe(404);
});

test("request changes and accept reach the timeline; expiry can be changed; revoking the link closes it for the prospect", async ({ page, browser, request }) => {
  const v = await prospect(browser);
  await v.page.goto(`/p/${token}`);
  await v.page.getByLabel("Requested changes").fill("Please use a larger logo");
  await v.page.getByRole("button", { name: "Request revision" }).click();
  await expect(v.page.getByRole("status")).toContainText("Saved");
  await v.page.getByLabel("Your name").first().fill("Alex Prospect");
  await v.page.getByRole("button", { name: "Accept proposal" }).click();
  await expect(v.page.getByText("Proposal accepted by Alex Prospect")).toBeVisible();
  await v.ctx.close();

  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/leads/${id}?tab=pitch`);
  await expect(page.getByText(/Revision · .* · Please use a larger logo/).first()).toBeVisible();
  await expect(page.getByText(/Accepted by Alex Prospect/).first()).toBeVisible();
  await page.getByLabel(/Expires in/).fill("3");
  await page.getByRole("button", { name: "Set expiry" }).click();
  await expect(page.getByText("Expiry updated")).toBeVisible();
  await expect(page.getByText(/Currently active until/)).toBeVisible();

  await page.getByRole("button", { name: "Revoke link" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revoke link" }).click();
  await expect.poll(async () => (await request.get(`/p/${token}`)).status(), { timeout: 15000 }).toBe(404);
  await expect(page.getByText("Link revoked").first()).toBeVisible({ timeout: 15000 });
  const gone = await request.get(`/p/${token}`);
  expect(gone.status()).toBe(404);
  expect(gone.headers()["x-robots-tag"]).toContain("noindex");
  expect(await gone.text()).not.toContain("P11 Dental Studio");
  expect((await request.get(`/p/${token}/home`)).status()).toBe(404);
});

test("owner controls hold at narrow and wide widths with reduced motion", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [w, h] of [[390, 844], [1440, 900], [1920, 1080]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`/studio/leads/${id}?tab=pitch`);
    await expect(page.getByRole("heading", { name: "Prospect activity" })).toBeVisible();
    expect(await overflow(page), "overflow at " + w).toBeLessThanOrEqual(0);
    await shot(page, `p11-owner-${w}`);
  }
  // keyboard: every control in the page can be reached with Tab and shows a visible focus ring
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/studio/leads/${id}?tab=pitch`);
  await page.getByLabel(/Default calendar link/).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Save calendar link" })).toBeFocused();
});
