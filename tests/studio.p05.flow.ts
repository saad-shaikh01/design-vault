import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

/**
 * P5 WhatsApp UI. No real WhatsApp is ever contacted: assisted mode only opens a wa.me link, and the
 * browser requests to wa.me are stubbed below. Cloud mode is only switched on without server
 * credentials, so a send would be blocked before any request.
 */
const owner = { username: "owner", password: process.env.STUDIO_TEST_PASSWORD! };
const auth = { Authorization: "Basic " + Buffer.from("owner:" + owner.password).toString("base64") };
const shots = process.env.STUDIO_SHOTS;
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
const shot = async (page: Page, name: string) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
};
async function pitchedLead(request: APIRequestContext, n: number) {
  const { id } = await post(request, "/api/studio", {
    op: "create",
    name: `P5Flow Business ${n}`,
    industry: "Dental",
    city: "Leeds",
    contact: "Alex",
    email: `p5flow${n}@example.test`,
    phone: `07700 9002${String(n).padStart(2, "0")}`,
  });
  const batch = await post(request, "/api/studio", { op: "batch", ids: [id] });
  const lead = batch.leads.find((p: { id: string }) => p.id === id);
  await post(request, "/api/studio", { op: "publish", id, version: lead.version, scope: "Website concept", price: 500, timeline: "2 weeks", days: 30 });
  return id as string;
}

test.describe.configure({ mode: "serial" });
let main = "";
test.beforeAll(async ({ playwright, baseURL }) => {
  origin = baseURL!;
  const ctx = await playwright.request.newContext({ baseURL });
  main = await pitchedLead(ctx, 1);
  await post(ctx, "/api/studio/messaging", {
    op: "settings",
    sender: "Saad Studio",
    postalAddress: "1 High Street, Leeds, UK",
    windowStart: 0,
    windowEnd: 24,
    timezone: "UTC",
    emailCap: 10,
    whatsappCap: 10,
    whatsappMode: "mock",
    whatsappLive: false,
  });
  await ctx.dispose();
});
test.afterAll(async ({ playwright, baseURL }) => {
  const ctx = await playwright.request.newContext({ baseURL });
  await post(ctx, "/api/studio/messaging", { op: "settings", whatsappMode: "mock", whatsappLive: false });
  await ctx.dispose();
});

test("settings: mode banner, styled dropdowns, assisted mode, Cloud API behind a confirm dialog", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/settings");
  const section = page.getByRole("region", { name: "WhatsApp" }).or(page.locator("section", { has: page.getByRole("heading", { name: "WhatsApp", exact: true }) }));
  const toast = page.getByRole("region", { name: "Notifications" });
  await expect(section.getByRole("status").first()).toContainText("Mock mode");
  // styled dropdown: keyboard open, Escape closes and returns focus, outside click closes
  const mode = section.getByRole("button", { name: /^Mode:/ });
  await mode.focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("listbox", { name: "Mode" });
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(mode).toBeFocused();
  await mode.click();
  await expect(list).toBeVisible();
  await section.getByRole("heading", { name: "WhatsApp", exact: true }).click();
  await expect(list).toBeHidden();
  await mode.click();
  await page.getByRole("option", { name: /^Assisted/ }).click();
  await section.getByRole("button", { name: /^Default country/ }).click();
  await page.getByRole("option", { name: "United Kingdom (+44)" }).click();
  await section.getByRole("button", { name: "Save WhatsApp settings" }).click();
  await expect(toast).toContainText("Settings saved");
  await expect(section.getByRole("status").first()).toContainText("Assisted mode");
  await expect(section.getByRole("status").first()).toContainText("Nothing is sent automatically");
  await shot(page, "p5-settings-assisted");

  // Cloud API: credentials are server-side only, the live switch needs a template and a confirmation
  await section.getByRole("button", { name: /^Mode:/ }).click();
  await page.getByRole("option", { name: /^Cloud API/ }).click();
  await section.getByLabel("Template name").first().fill("website_concept_intro");
  await section.getByLabel("Language").first().fill("en_GB");
  await section.getByLabel("Parameters in order").first().fill("contact, business, pitch_link");
  await section.getByRole("button", { name: "Save WhatsApp settings" }).click();
  await expect(toast).toContainText("Settings saved");
  await expect(section).toContainText("Server credentials missing");
  await expect(section).toContainText("Cloud API is selected but not switched on");
  expect((await getJson(request, "/api/studio/messaging")).whatsapp.mode).toBe("mock");
  // the API refuses to switch it on without the confirmation flag
  const bad = await request.post("/api/studio/messaging", { data: { op: "settings", whatsappLive: true }, headers: { ...auth, Origin: origin } });
  expect(bad.status()).toBeGreaterThanOrEqual(400);
  await section.getByRole("button", { name: "Turn Cloud API on…" }).click();
  const dialog = page.getByRole("dialog", { name: "Turn the WhatsApp Cloud API on?" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("marked as opted in");
  await shot(page, "p5-confirm-cloud");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(section.getByRole("status").first()).not.toContainText("Cloud API is on");
  await section.getByRole("button", { name: "Turn Cloud API on…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Turn Cloud API on" }).click();
  await expect(section.getByRole("status").first()).toContainText("Cloud API is on");
  await expect(section).toContainText("server credentials are missing");
  await shot(page, "p5-settings-cloud");
  // no credential names or values leak into the payload beyond variable names
  const payload = await (await request.get("/api/studio/messaging", { headers: auth })).text();
  expect(payload).not.toMatch(/Bearer|EAAG/);
  // back to assisted for the next tests (leaving cloud switches live off)
  await section.getByRole("button", { name: /^Mode:/ }).click();
  await page.getByRole("option", { name: /^Assisted/ }).click();
  await section.getByRole("button", { name: "Save WhatsApp settings" }).click();
  await expect(section.getByRole("status").first()).toContainText("Assisted mode");
  expect((await getJson(request, "/api/studio/messaging")).settings.whatsappLive).toBe(false);
});

test("assisted send: opens a wa.me link, nothing is recorded until Mark as sent", async ({ page, context, request }) => {
  await context.route("https://wa.me/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>wa.me stub</title>" }));
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/leads/${main}?tab=outreach`);
  const box = page.getByRole("region", { name: "Drafts and approvals" });
  await box.getByRole("button", { name: /^Channel:/ }).click();
  await page.getByRole("option", { name: "WhatsApp" }).click();
  await expect(box.getByRole("region", { name: "WhatsApp consent" })).toBeVisible();
  await box.getByRole("button", { name: "Create draft" }).click();
  const card = page.getByRole("list", { name: "Drafts for this lead" }).getByRole("listitem").first();
  await expect(card).toContainText("Draft");
  await expect(card.locator('[data-wa-mode="assisted"]')).toContainText("Assisted");
  await card.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(card).toContainText("Approved");
  const send = card.getByRole("button", { name: "Send on WhatsApp" });
  await expect(send).toBeVisible();
  await shot(page, "p5-card-assisted");
  const [popup] = await Promise.all([context.waitForEvent("page"), send.click()]);
  await popup.waitForLoadState();
  expect(popup.url()).toMatch(/^https:\/\/wa\.me\/447700900201\?text=/);
  expect(decodeURIComponent(popup.url().split("?text=")[1])).toContain("Alex");
  await popup.close();
  // the prompt appears, keyboard focus is on "Mark as sent", and the message is still approved
  const confirm = card.getByRole("group", { name: "Confirm the WhatsApp message was sent" });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole("button", { name: "Mark as sent" })).toBeFocused();
  await shot(page, "p5-confirm-sent");
  expect((await getJson(request, `/api/studio/messages?lead=${main}&status=all`)).messages[0].status).toBe("approved");
  // Escape dismisses without recording
  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  expect((await getJson(request, `/api/studio/messages?lead=${main}&status=all`)).messages[0].status).toBe("approved");
  expect((await getJson(request, "/api/studio/messaging")).outbox.filter((o: { channel: string }) => o.channel === "whatsapp")).toHaveLength(0);
  // open again and confirm
  const [again] = await Promise.all([context.waitForEvent("page"), send.click()]);
  await again.close();
  await confirm.getByRole("button", { name: "Mark as sent" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Marked as sent");
  await expect(card).toContainText("Sent");
  await expect(card).toContainText("via whatsapp-assisted");
  const list = await getJson(request, `/api/studio/messages?lead=${main}&status=sent`);
  expect(list.messages).toHaveLength(1);
  const lead = (await getJson(request, `/api/studio/leads/${main}`)).lead;
  expect(lead.stage).toBe("Contacted");
  // a sent message cannot be marked again
  const again2 = await request.post("/api/studio/messages", { data: { op: "mark-sent", id: list.messages[0].id }, headers: { ...auth, Origin: origin } });
  expect(again2.status()).toBeGreaterThanOrEqual(400);
});

test("consent: record and withdraw an opt-in with the keyboard", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/leads/${main}?tab=outreach`);
  const box = page.getByRole("region", { name: "Drafts and approvals" });
  await box.getByRole("button", { name: /^Channel:/ }).click();
  await page.getByRole("option", { name: "WhatsApp" }).click();
  const consent = box.getByRole("region", { name: "WhatsApp consent" });
  await consent.getByLabel("How did they agree? (optional)").fill("asked me to message on WhatsApp");
  await page.keyboard.press("Enter");
  await expect(consent).toContainText("Opted in on");
  await expect(consent).toContainText("asked me to message on WhatsApp");
  expect((await getJson(request, `/api/studio/leads/${main}`)).lead.optIn.note).toBe("asked me to message on WhatsApp");
  await shot(page, "p5-consent");
  await consent.getByRole("button", { name: "Withdraw opt-in" }).click();
  await expect(consent.getByRole("button", { name: "Record opt-in" })).toBeVisible();
});

test("no overflow and reduced motion on settings and the lead workspace at every width", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const w of [320, 768, 1440, 1920, 2560]) {
    await page.setViewportSize({ width: w, height: 900 });
    for (const path of ["/studio/settings", `/studio/leads/${main}?tab=outreach`]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: path.includes("settings") ? "WhatsApp" : "Drafts and approvals", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} at ${w}`).toBeLessThanOrEqual(0);
    }
    if (w === 320 || w === 1440) {
      await page.goto("/studio/settings");
      await shot(page, `p5-settings-${w}`);
    }
  }
});
