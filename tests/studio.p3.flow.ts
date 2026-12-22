import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
const owner = {
  username: "owner",
  password: process.env.STUDIO_TEST_PASSWORD!,
};
const shots = process.env.STUDIO_SHOTS;
let origin = "";
const auth = {
  Authorization: "Basic " + Buffer.from("owner:" + owner.password).toString("base64"),
};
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
const tag = "P3Flow";
/** A lead with email, phone, a demo and a published private link. */
async function pitchedLead(request: APIRequestContext, n: number, over: object = {}) {
  const { id } = await post(request, "/api/studio", {
    op: "create",
    name: `${tag} Business ${n}`,
    industry: "Dental",
    city: "Leeds",
    contact: "Alex",
    email: `p3flow${n}@example.test`,
    phone: `+4478000100${String(n).padStart(2, "0")}`,
    ...over,
  });
  const batch = await post(request, "/api/studio", { op: "batch", ids: [id] });
  const lead = batch.leads.find((p: { id: string }) => p.id === id);
  await post(request, "/api/studio", {
    op: "publish",
    id,
    version: lead.version,
    scope: "Website concept",
    price: 500,
    timeline: "2 weeks",
    days: 30,
  });
  return id as string;
}
const draft = (request: APIRequestContext, leadId: string, channel = "email") =>
  post(request, "/api/studio/messages", {
    op: "create",
    leadId,
    channel,
    templateId: `default-${channel}-first`,
  });
const shot = async (page: Page, name: string) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}.png` });
};

test.describe.configure({ mode: "serial" });
let main = "";
test.beforeAll(async ({ playwright, baseURL }) => {
  origin = baseURL!;
  const ctx = await playwright.request.newContext({ baseURL });
  main = await pitchedLead(ctx, 1);
  await ctx.dispose();
});

test("API needs the owner and sending is blocked until settings are complete", async ({ page, request }) => {
  expect((await request.get("/api/studio/messages")).status()).toBe(401);
  expect((await request.get("/api/studio/templates")).status()).toBe(401);
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio");
  // dashboard warns that nothing can be sent yet and that the provider is the mock
  await expect(page.getByRole("list", { name: "Warnings" })).toContainText("Provider is in mock mode");
  // a draft can be created and approved, but sending is refused with a clear reason
  const api = request;
  await post(api, "/api/studio/messaging", { op: "settings", sender: "", postalAddress: "", windowStart: 0, windowEnd: 24, timezone: "UTC", emailCap: 10, whatsappCap: 10 });
  const m = await post(api, "/api/studio/messages", { op: "create", leadId: main, channel: "email", templateId: "default-email-first" });
  await post(api, "/api/studio/messages", { op: "approve", ids: [m.id] });
  const sent = await post(api, "/api/studio/messages", { op: "send", id: m.id });
  expect(sent.result.ok).toBe(false);
  expect(sent.result.code).toBe("settings_incomplete");
  await post(api, "/api/studio/messages", { op: "cancel", ids: [m.id] });
  await post(api, "/api/studio/messages", { op: "delete", id: m.id });
});

test("settings: sender, rules and styled dropdowns (keyboard, Escape, outside click)", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/settings");
  await expect(page.getByRole("heading", { name: "Sender and sending rules" })).toBeVisible();
  await expect(page.getByText("Sending is blocked until you add")).toBeVisible();
  await page.getByLabel("Sender name").fill("Saad Studio");
  await page.getByLabel("Postal address").fill("1 High Street, Leeds, UK");
  // styled dropdown: keyboard open, Escape closes and returns focus
  const zone = page.getByRole("button", { name: /^Time zone for caps and the send window: UTC/ });
  await zone.focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("listbox", { name: "Time zone for caps and the send window" });
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(zone).toBeFocused();
  // outside click closes
  await zone.click();
  await expect(list).toBeVisible();
  await page.getByRole("heading", { name: "Sender and sending rules" }).click();
  await expect(list).toBeHidden();
  // open the send window all day so the test does not depend on the clock
  await page.getByRole("button", { name: /^Send window closes/ }).click();
  await page.getByRole("option", { name: "24:00" }).click();
  await page.getByRole("button", { name: /^Send window opens/ }).click();
  await page.getByRole("option", { name: "00:00" }).click();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Settings saved");
  await expect(page.getByText("Sending is blocked until you add")).toBeHidden();
  // suppression list: add and remove an entry, errors are readable
  await page.getByLabel("Value").fill("not-an-email");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("valid email");
  await page.getByLabel("Value").fill("blocked@example.test");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("cell", { name: "blocked@example.test", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Remove blocked@example.test from the suppression list" }).click();
  await expect(page.getByRole("cell", { name: "blocked@example.test", exact: true })).toBeHidden();
  await shot(page, "p3-settings");
});

test("draft → edit (variable validation) → approve → mock send from the lead workspace", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/leads/${main}?tab=outreach`);
  const box = page.getByRole("region", { name: "Drafts and approvals" });
  await expect(box.getByText("No drafts for this lead yet")).toBeVisible();
  await box.getByRole("button", { name: "Create draft" }).click();
  const list = page.getByRole("list", { name: "Drafts for this lead" });
  const card = list.getByRole("listitem").first();
  await expect(card).toContainText("Draft");
  await expect(card).toContainText(`A website concept for ${tag} Business 1`);
  await expect(card).not.toContainText("{{");
  // editing: unknown variable is rejected, Escape closes and returns focus
  await card.getByRole("button", { name: "Edit" }).click();
  const msg = card.getByLabel("Message");
  await msg.fill("Hi {{oops}}");
  await card.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Unknown variable {{oops}}");
  await page.keyboard.press("Escape");
  await expect(card.getByLabel("Message")).toBeHidden();
  await expect(card.getByRole("button", { name: "Edit" })).toBeFocused();
  await card.getByRole("button", { name: "Edit" }).click();
  await card.getByLabel("Message").fill("Hello {{contact}}, a concept for {{business}}: {{pitch_link}}\nUnsubscribe: {{unsubscribe_link}}");
  await card.getByRole("button", { name: "Save draft" }).click();
  await expect(card).toContainText("Hello Alex, a concept for " + tag + " Business 1");
  // nothing is sent until approved: there is no send button on a draft
  await expect(card.getByRole("button", { name: /Send now/ })).toHaveCount(0);
  await card.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(card).toContainText("Approved");
  await shot(page, "p3-lead-outbox");
  await card.getByRole("button", { name: "Send now (mock)" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Sent to the mock outbox");
  await expect(card).toContainText("Sent");
  await expect(card).toContainText("not delivered to anyone");
  // the lead moved to Contacted and the timeline records the send
  await expect(page.getByText("Contacted · ")).toBeVisible();
  // the mock outbox shows the exact message, footer and unsubscribe headers
  await page.goto("/studio/settings");
  const out = page.getByRole("region", { name: "Mock outbox" });
  await expect(out).toContainText("p3flow1@example.test");
  await expect(out).toContainText("1 High Street, Leeds, UK");
  await expect(out).toContainText("List-Unsubscribe-Post: List-Unsubscribe=One-Click");
  await expect(page.getByRole("region", { name: "Send log" })).toContainText("sent");
});

test("dashboard: approve a draft and send it from the Today queue", async ({ page, request }) => {
  const id = await pitchedLead(request, 2);
  await draft(request, id);
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio");
  const drafts = page.getByRole("region", { name: "Drafts to approve" });
  await expect(drafts).toContainText(`${tag} Business 2`);
  await drafts.getByRole("button", { name: `Approve draft for ${tag} Business 2` }).click();
  await expect(drafts).not.toContainText(`${tag} Business 2`);
  const now = page.getByRole("region", { name: "Send now" });
  await expect(now).toContainText(`${tag} Business 2`);
  await now.getByRole("button", { name: `Send message to ${tag} Business 2 (mock provider)` }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("sent to the mock outbox");
  await expect(now).not.toContainText(`${tag} Business 2`);
  await expect(page.getByRole("region", { name: "Sent today" })).toContainText(/Email\s*[1-9]/);
  await shot(page, "p3-dashboard");
});

test("outbox: batch approval shows recipients and caps, Escape cancels, empty state", async ({ page, request }) => {
  const a = await pitchedLead(request, 3);
  const b = await pitchedLead(request, 4);
  await draft(request, a);
  await draft(request, b);
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/outbox");
  await expect(page.getByRole("heading", { name: "Outbox", level: 1 })).toBeVisible();
  await expect(page.getByText("Provider is in mock mode")).toBeVisible();
  await page.getByRole("checkbox", { name: "Select all drafts on this page" }).check();
  await page.getByRole("button", { name: "Approve…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Recipients");
  await expect(dialog).toContainText(`${tag} Business 3`);
  await expect(dialog).toContainText("daily cap");
  await expect(dialog).toContainText("Nothing is sent by approving");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Approve…" })).toBeVisible();
  await page.getByRole("button", { name: "Approve…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("approved");
  await expect(page.getByText("No drafts waiting")).toBeVisible();
  await shot(page, "p3-outbox-empty");
  await page.getByRole("button", { name: /^Ready to send/ }).click();
  await expect(page).toHaveURL(/status=approved%2Cscheduled|status=approved,scheduled/);
  await expect(page.getByRole("list", { name: "Ready to send" })).toContainText(`${tag} Business 3`);
  // cancelling needs confirmation
  const card = page.getByRole("listitem").filter({ hasText: `${tag} Business 4` });
  await card.getByRole("button", { name: "Cancel message" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel message" }).click();
  await page.getByRole("button", { name: /^Cancelled/ }).click();
  await expect(page.getByRole("list", { name: "Cancelled" })).toContainText(`${tag} Business 4`);
});

test("templates: variable validation, live preview and insert", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/templates");
  await expect(page.getByRole("heading", { name: "Templates", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "New template" }).click();
  const form = page.getByRole("form", { name: "Template editor" });
  await form.getByLabel("Name").fill("Mine");
  await form.getByLabel("Subject").fill("Hello {{business}}");
  await form.getByRole("textbox", { name: "Message", exact: true }).fill("Hi {{contact}}, {{nope}}");
  await expect(form.getByRole("alert")).toContainText("Unknown variable {{nope}}");
  await expect(form.getByRole("button", { name: "Create template" })).toBeDisabled();
  await form.getByRole("textbox", { name: "Message", exact: true }).fill("Hi {{contact}} ");
  await form.getByRole("button", { name: "{{city}}" }).click();
  await expect(form.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("Hi {{contact}} {{city}}");
  await expect(form.getByText("Hi Alex Leeds")).toBeVisible();
  await form.getByRole("button", { name: "Create template" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Template saved");
  await expect(page.getByRole("list", { name: "Templates" })).toContainText("Mine");
  await shot(page, "p3-templates");
});

test("unsubscribe link cancels queued messages and suppresses the lead", async ({ page, browser, baseURL, request }) => {
  const id = await pitchedLead(request, 5);
  const m = await draft(request, id);
  const w = await draft(request, id, "whatsapp");
  await post(request, "/api/studio/messages", { op: "approve", ids: [m.id] });
  await post(request, "/api/studio/messages", { op: "schedule", ids: [w.id], at: "2999-01-01T10:00:00Z" });
  const list = await getJson(request, `/api/studio/messages?lead=${id}&status=all`);
  const body: string = list.messages.find((x: { id: string }) => x.id === m.id).body;
  const url = body.match(/\/u\/[a-f0-9]{48}/)![0];
  // public page: no sign-in, a GET only asks for confirmation
  const client = await browser.newPage({ baseURL });
  const get = await client.goto(url);
  expect(get!.status()).toBe(200);
  await expect(client.getByRole("heading", { name: "Unsubscribe" })).toBeVisible();
  const still = await getJson(request, `/api/studio/messages?lead=${id}&status=approved,scheduled`);
  expect(still.total).toBe(2);
  await client.getByRole("button", { name: "Unsubscribe" }).click();
  await expect(client.getByRole("heading", { name: "You are unsubscribed" })).toBeVisible();
  const after = await getJson(request, `/api/studio/messages?lead=${id}&status=cancelled`);
  expect(after.total).toBe(2);
  expect((await client.request.get("/u/" + "0".repeat(48))).status()).toBe(404);
  await client.close();
  // the lead is suppressed: no new drafts, and the list shows it on the suppression table
  const refused = await request.post("/api/studio/messages", {
    data: { op: "create", leadId: id, channel: "email", templateId: "default-email-first" },
    headers: { ...auth, Origin: origin },
  });
  expect(refused.ok()).toBe(false);
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/settings");
  await expect(page.getByRole("cell", { name: "p3flow5@example.test", exact: true })).toBeVisible();
  await page.goto(`/studio/leads/${id}`);
  await expect(page.getByText("Unsubscribed via link").first()).toBeVisible();
});

test("lead list: generate drafts for selected leads with a confirm dialog", async ({ page, request }) => {
  await pitchedLead(request, 6);
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/leads?q=" + tag + "+Business+6");
  await page.getByRole("checkbox", { name: `Select ${tag} Business 6` }).check();
  await page.getByRole("button", { name: "Generate drafts" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Nothing is approved or sent");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Generate drafts" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Generate drafts" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("1 draft created");
});

test("reduced motion and layout at 320, 768, 1440, 1920 and 2560", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/outbox?status=sent");
  const card = page.locator(".mg-card").first();
  await expect(card).toBeVisible();
  expect(await card.evaluate((e) => getComputedStyle(e).animationName)).toBe("none");
  for (const w of [320, 768, 1440, 1920, 2560]) {
    await page.setViewportSize({ width: w, height: w > 1000 ? 1100 : 900 });
    for (const path of ["/studio/outbox", "/studio/outbox?status=sent", "/studio/templates", "/studio/settings", `/studio/leads/${main}?tab=outreach`]) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} at ${w}`).toBeLessThanOrEqual(0);
    }
    if (w === 320 || w === 2560) await shot(page, `p3-outbox-${w}`);
  }
});
