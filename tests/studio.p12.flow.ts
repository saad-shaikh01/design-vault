import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

/**
 * P12 notifications and Today digest. Email alerts would go to the Mock adapter and Telegram has no token in this
 * environment, so nothing is ever sent outside the app. The browser Notification API is replaced by a recorder.
 */
const owner = { username: "owner", password: process.env.STUDIO_TEST_PASSWORD! };
const auth = { Authorization: "Basic " + Buffer.from("owner:" + owner.password).toString("base64") };
const shots = process.env.STUDIO_SHOTS;
let origin = "";
let leadId = "";
const email = "p12flow@example.test";
const phone = "+44 7700 900912";

const post = async (request: APIRequestContext, url: string, data: object) => {
  const r = await request.post(url, { data, headers: { ...auth, Origin: origin } });
  expect(r.ok(), await r.text()).toBeTruthy();
  return r.json();
};
const shot = async (page: Page, name: string) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
};
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const reply = (request: APIRequestContext, text: string) => post(request, "/api/studio/inbox", { op: "log-reply", leadId, channel: "email", text });
const notes = (request: APIRequestContext) => request.get("/api/studio/notifications", { headers: auth }).then((r) => r.json());
const off = { app: false, email: false, telegram: false, browser: false };
const app = { ...off, app: true };

test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ playwright, baseURL }) => {
  origin = baseURL!;
  const ctx = await playwright.request.newContext({ baseURL });
  const made = await post(ctx, "/api/studio", { op: "create", name: "P12Flow Bakery", industry: "Bakery", city: "Leeds", contact: "Alex", email, phone });
  leadId = made.id;
  await post(ctx, "/api/studio/messaging", { op: "settings", sender: "Saad Studio", postalAddress: "1 High Street, Leeds, UK", windowStart: 0, windowEnd: 24, timezone: "UTC", emailProvider: "mock", realSending: false, whatsappMode: "mock", whatsappLive: false });
  await ctx.dispose();
});

test("the notification endpoint needs the owner login", async ({ request }) => {
  expect((await request.get("/api/studio/notifications")).status()).toBe(401);
  expect((await request.get("/api/studio/notifications?feed=1")).status()).toBe(401);
  expect((await request.post("/api/studio/notifications", { data: { op: "read", ids: "all" } })).status()).toBe(401);
});

test("a logged reply appears in the centre with a fixed title and no contact details, and the sidebar badge counts it", async ({ page, request }) => {
  await post(request, "/api/studio/notifications", { op: "settings", settings: { types: { reply_logged: app, pitch_opened: app, follow_up_due: app, send_failed: app, cap_reached: app, digest: app } } });
  // earlier flows in the shared database (for example P11 pitch opens, which now raise P12 alerts) leave unread alerts behind
  await post(request, "/api/studio/notifications", { op: "read", ids: "all" });
  await reply(request, `Interested! Call me on ${phone} or write to ${email}`);
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/notifications");
  await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
  const list = page.getByRole("list", { name: "Notifications" });
  const item = list.getByRole("listitem").filter({ hasText: "Reply received" }).first();
  await expect(item).toBeVisible();
  await expect(item).toContainText("P12Flow Bakery replied by email");
  const text = await page.locator("main").innerText();
  expect(text).not.toContain(email);
  expect(text).not.toContain("7700 900912");
  await expect(page.getByRole("navigation", { name: "Studio" }).getByRole("link", { name: /Notifications/ }).locator(".st-badge")).toHaveText("1");
  await shot(page, "p12-centre");
});

test("mark read, unread filter, mark unread and mark all read", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/notifications");
  const item = page.getByRole("listitem").filter({ hasText: "Reply received" }).first();
  await expect(item).toHaveAttribute("data-unread", "true");
  await page.getByRole("button", { name: "Mark read: Reply received" }).first().click();
  await expect(item).not.toHaveAttribute("data-unread", "true");
  await expect(page.getByRole("button", { name: "Mark unread: Reply received" }).first()).toBeVisible();
  await page.getByRole("button", { name: "Unread", exact: true }).click();
  await expect(page.getByRole("button", { name: "Unread", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("No unread notifications")).toBeVisible();
  await page.getByRole("button", { name: "All", exact: true }).click();
  await page.getByRole("button", { name: "Mark unread: Reply received" }).first().click();
  await expect(page.getByRole("button", { name: "Mark all read" })).toBeEnabled();
  await page.getByRole("button", { name: "Mark all read" }).click();
  await expect(page.getByRole("button", { name: "Mark all read" })).toBeDisabled();
  expect((await notes(request)).unread).toBe(0);
});

test("per-type switch: turning Reply logged off in the page stops new reply alerts after saving, keyboard operable", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/notifications");
  const sw = page.getByRole("switch", { name: "Reply logged · In app" });
  await expect(sw).toBeChecked();
  const before = (await notes(request)).items.length;
  await sw.focus();
  await page.keyboard.press("Space");
  await expect(sw).not.toBeChecked();
  const save = page.getByRole("button", { name: "Save settings" });
  await expect(save).toBeEnabled();
  await expect(page.getByText("You have unsaved changes.")).toBeVisible();
  await save.click();
  await expect(page.getByText("Notification settings saved")).toBeVisible();
  await reply(request, "Second message while the alert is off");
  expect((await notes(request)).items.length).toBe(before);
  // back on
  await sw.focus();
  await page.keyboard.press("Space");
  await save.click();
  await expect(page.getByRole("button", { name: "Save settings" })).toBeDisabled();
  await reply(request, "Third message with the alert back on");
  expect((await notes(request)).items.length).toBe(before + 1);
});

test("styled dropdowns: keyboard open, arrows, Escape returns focus, outside click closes, choice is saved", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/notifications");
  const hour = page.getByRole("button", { name: /^Quiet from hour: / });
  await hour.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("listbox");
  await expect(menu).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(hour).toBeFocused();
  await hour.click();
  await expect(menu).toBeVisible();
  await page.getByRole("heading", { name: "Notifications", level: 1 }).click(); // outside
  await expect(menu).toBeHidden();
  await hour.click();
  await page.getByRole("option", { name: "23" }).click();
  await expect(hour).toHaveAccessibleName("Quiet from hour: 23");
  await page.getByRole("switch", { name: "Quiet hours" }).check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Notification settings saved")).toBeVisible();
  const s = (await notes(request)).settings;
  expect(s).toMatchObject({ quietEnabled: true });
  expect(s.quietStart.startsWith("23:")).toBe(true);
  await shot(page, "p12-settings");
});

test("quiet hours banner shows while they are active and external alerts are held (the centre still updates)", async ({ page, request }) => {
  await post(request, "/api/studio/notifications", { op: "settings", settings: { quietEnabled: true, quietStart: "00:00", quietEnd: "23:45", timezone: "UTC", email: "owner-alerts@example.test", types: { reply_logged: { ...app, email: true } } } });
  const before = (await notes(request)).items.length;
  await reply(request, "Quiet-hours reply");
  const state = await notes(request);
  expect(state.quiet).toBe(true);
  expect(state.items.length).toBe(before + 1);
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/notifications");
  await expect(page.getByRole("status").filter({ hasText: "Quiet hours are on right now" })).toBeVisible();
  // the feed for a browser tab stays empty during quiet hours
  expect((await (await request.get("/api/studio/notifications?feed=1", { headers: auth })).json()).alerts).toEqual([]);
  await post(request, "/api/studio/notifications", { op: "settings", settings: { quietEnabled: false } });
});

test("browser notifications: an open tab shows a fixed-title alert once permission is granted", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.addInitScript(() => {
    const seen: { title: string; body: string }[] = [];
    (window as unknown as { __seen: typeof seen }).__seen = seen;
    class Fake {
      static permission = "granted";
      static requestPermission = async () => "granted";
      onclick: (() => void) | null = null;
      constructor(title: string, o: { body?: string }) {
        seen.push({ title, body: o?.body ?? "" });
      }
    }
    (window as unknown as { Notification: unknown }).Notification = Fake;
  });
  await post(request, "/api/studio/notifications", { op: "settings", settings: { types: { reply_logged: { ...app, browser: true } } } });
  await page.goto("/studio/notifications");
  await expect(page.getByRole("button", { name: "Allowed in this browser" })).toBeDisabled();
  await reply(request, "Browser alert please");
  await page.evaluate(() => window.dispatchEvent(new Event("studio:notifications")));
  await expect.poll(() => page.evaluate(() => (window as unknown as { __seen: unknown[] }).__seen.length)).toBe(1);
  const seen = await page.evaluate(() => (window as unknown as { __seen: { title: string; body: string }[] }).__seen);
  expect(seen[0].title).toBe("Reply received");
  expect(seen[0].body + seen[0].title).not.toMatch(/@|7700/);
  // handed over once
  await page.evaluate(() => window.dispatchEvent(new Event("studio:notifications")));
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as unknown as { __seen: unknown[] }).__seen.length)).toBe(1);
});

test("digest: settings, preview of today and 'Send digest now' puts it in the centre", async ({ page, request }) => {
  await post(request, "/api/studio/notifications", { op: "settings", settings: { types: { reply_logged: app } } });
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/notifications");
  const digest = page.locator("section[aria-labelledby=nt-digest]");
  await expect(digest.locator(".nt-preview")).toContainText("Sent today:");
  await expect(digest.getByText("No scheduled digest has run yet.")).toBeVisible();
  await digest.getByRole("switch", { name: "Send a daily digest" }).check();
  await digest.getByRole("button", { name: /^Digest time hour: / }).click();
  await page.getByRole("option", { name: "07" }).click();
  await expect(digest.getByRole("button", { name: "Send digest now" })).toBeDisabled(); // unsaved changes first
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Notification settings saved")).toBeVisible();
  await digest.getByRole("button", { name: "Send digest now" }).click();
  const item = page.getByRole("listitem").filter({ hasText: "Daily digest" }).first();
  await expect(item).toBeVisible();
  await expect(item).toContainText("Follow-ups due:");
  expect(await item.innerText()).not.toContain(email);
  expect((await notes(request)).settings.digest).toMatchObject({ enabled: true });
  await shot(page, "p12-digest");
});

test("invalid settings are refused with a plain message", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/notifications");
  await page.getByLabel("Alert email address (yours)").fill("not-an-email");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText(/Enter a valid email address/)).toBeVisible();
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByLabel("Alert email address (yours)")).not.toHaveValue("not-an-email");
});

test("no overflow from 320 to 2560 and reduced motion removes the transitions", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const w of [320, 768, 1440, 1920, 2560]) {
    await page.setViewportSize({ width: w, height: w > 1000 ? 1100 : 900 });
    await page.goto("/studio/notifications");
    await expect(page.locator("main h1").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await overflow(page), `at ${w}`).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio/notifications");
  const knob = page.locator(".nt-switch span").first();
  await expect(knob).toBeVisible();
  expect(await knob.evaluate((el) => getComputedStyle(el).transitionDuration)).toMatch(/^0s/);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  expect(await page.locator(".nt-switch span").first().evaluate((el) => getComputedStyle(el).transitionDuration)).not.toMatch(/^0s/);
});
