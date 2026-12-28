import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

/**
 * P6 sequences. Email stays in mock mode for the whole run (the provider setting is never changed), so the
 * worker "sends" into the mock outbox and nothing can reach a real mailbox or WhatsApp. Time is real here:
 * steps with a delay of days are covered by the fake-clock unit tests; this flow uses day-0 steps, the send
 * window (to hold a step as "scheduled"), the pause switch, reply logging and suppression.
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
    name: `P6Flow Business ${n}`,
    industry: "Dental",
    city: "Leeds",
    contact: "Alex",
    email: `p6flow${n}@example.test`,
    phone: `07700 9003${String(n).padStart(2, "0")}`,
  });
  const batch = await post(request, "/api/studio", { op: "batch", ids: [id] });
  const lead = batch.leads.find((p: { id: string }) => p.id === id);
  await post(request, "/api/studio", { op: "publish", id, version: lead.version, scope: "Website concept", price: 500, timeline: "2 weeks", days: 30 });
  return id as string;
}
const settings = (extra: object = {}) => ({
  op: "settings",
  sender: "Saad Studio",
  postalAddress: "1 High Street, Leeds, UK",
  windowStart: 0,
  windowEnd: 24,
  timezone: "UTC",
  emailCap: 30,
  whatsappCap: 30,
  emailProvider: "mock",
  realSending: false,
  whatsappMode: "mock",
  whatsappLive: false,
  ...extra,
});
const sequenceName = "P6 nurture";
let a = "",
  b = "",
  c = "",
  d = "";
let seqId = "";

test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ playwright, baseURL }) => {
  origin = baseURL!;
  const ctx = await playwright.request.newContext({ baseURL });
  [a, b, c, d] = [await pitchedLead(ctx, 1), await pitchedLead(ctx, 2), await pitchedLead(ctx, 3), await pitchedLead(ctx, 4)];
  await post(ctx, "/api/studio/messaging", settings());
  await post(ctx, "/api/studio/sequences", { op: "resume" });
  await ctx.dispose();
});
test.afterAll(async ({ playwright, baseURL }) => {
  const ctx = await playwright.request.newContext({ baseURL });
  await post(ctx, "/api/studio/sequences", { op: "resume" });
  await post(ctx, "/api/studio/messaging", settings());
  await ctx.dispose();
});

test("builder: create a sequence with styled controls, keyboard and Escape", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/sequences");
  const toast = page.getByRole("region", { name: "Notifications" });
  const banner = page.getByRole("status").filter({ hasText: /mock mode/ });
  await expect(banner).toContainText("nothing is delivered");
  await expect(page.getByRole("list", { name: "Sequences" })).toContainText("Demo outreach");
  await page.getByRole("button", { name: "New sequence" }).click();
  const form = page.getByRole("form", { name: "Sequence builder" });
  await form.getByLabel("Name").fill(sequenceName);
  await expect(form.getByLabel("Name")).toHaveValue(sequenceName);
  // styled dropdown: keyboard open, Escape closes and returns focus, outside click closes
  const channel = form.getByRole("button", { name: /^Step 1 channel/ });
  await channel.focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("listbox", { name: "Step 1 channel" });
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(channel).toBeFocused();
  await channel.click();
  await expect(list).toBeVisible();
  await form.getByRole("heading", { name: "New sequence" }).click();
  await expect(list).toBeHidden();
  // second step: day 3 follow-up email
  await form.getByRole("button", { name: "Add step" }).click();
  await expect(form.getByLabel("Step 2 day")).toHaveValue("3");
  await form.getByRole("button", { name: /^Step 2 template/ }).click();
  await page.getByRole("option", { name: /follow-up email/ }).click();
  await form.getByRole("button", { name: /^Step 2 runs/ }).click();
  await expect(page.getByRole("option", { name: "Even after a reply" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(form.getByLabel("Name"), "name survived the edits").toHaveValue(sequenceName);
  await shot(page, "p6-builder");
  await form.getByRole("button", { name: "Create sequence" }).click();
  await expect(toast).toContainText(`Sequence “${sequenceName}” saved`);
  await expect(page).toHaveURL(/sequence=/);
  seqId = new URL(page.url()).searchParams.get("sequence")!;
  const saved = (await getJson(request, "/api/studio/sequences")).sequences.find((s: { id: string }) => s.id === seqId);
  expect(saved.steps.map((s: { delay_days: number }) => s.delay_days)).toEqual([0, 3]);
  // steps out of order are refused with a readable message
  await form.getByLabel("Step 1 day").fill("5");
  await form.getByRole("button", { name: "Save sequence" }).click();
  await expect(toast).toContainText("days must not go backwards");
  expect((await getJson(request, "/api/studio/sequences")).sequences.find((s: { id: string }) => s.id === seqId).steps.map((s: { delay_days: number }) => s.delay_days)).toEqual([0, 3]);
});

test("add leads from the list, approve the batch once, the worker sends day 0 to the mock outbox", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/leads?q=P6Flow");
  await expect(page.getByRole("link", { name: "P6Flow Business 1" })).toBeVisible();
  await page.getByRole("checkbox", { name: "Select all leads on this page" }).check();
  await page.getByRole("button", { name: /^Add to sequence/ }).click();
  await expect(page.getByRole("listbox", { name: "Add to sequence" })).toBeVisible();
  await page.getByRole("option", { name: sequenceName }).click();
  const confirm = page.getByRole("dialog", { name: /Add 4 leads to/ });
  await expect(confirm).toContainText("Nothing is scheduled or sent");
  await confirm.getByRole("button", { name: "Add to sequence" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("4 leads added, waiting for approval");
  // nothing is scheduled or sent before approval, even when the worker runs
  await post(request, "/api/studio/sequences", { op: "run" });
  expect((await getJson(request, "/api/studio/messaging")).outbox.filter((o: { subject: string }) => o.subject.includes("P6"))).toHaveLength(0);
  expect((await getJson(request, `/api/studio/messages?lead=${a}&status=all`)).messages).toHaveLength(0);

  await page.goto(`/studio/sequences?sequence=${seqId}&status=waiting`);
  const table = page.getByRole("table", { name: `Leads in ${sequenceName}` });
  await expect(table.getByRole("row")).toHaveCount(5);
  await page.getByRole("button", { name: /^Approve 4 waiting/ }).click();
  const dialog = page.getByRole("dialog", { name: /Approve 4 leads/ });
  await expect(dialog).toContainText("Recipients");
  await expect(dialog).toContainText("daily cap".replace("daily cap", "on day 0"));
  await expect(dialog).toContainText("mock mode");
  await shot(page, "p6-approve");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(table.getByRole("row")).toHaveCount(5); // still waiting
  await page.getByRole("button", { name: /^Approve 4 waiting/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve and start" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("4 leads approved");
  // scheduled emails are not sent until the worker runs; press "Check due steps now" (the same code path as the loop)
  await page.getByRole("button", { name: "Check due steps now" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("4 sent");
  const outbox = (await getJson(request, "/api/studio/messaging")).outbox as { channel: string; subject: string; to: string }[];
  expect(outbox.filter((o) => o.to.startsWith("p6flow"))).toHaveLength(4);
  await page.getByRole("button", { name: "Running", exact: true }).click();
  await expect(page.getByRole("table", { name: `Leads in ${sequenceName}` }).getByText("Step 2 of 2").first()).toBeVisible();
  await shot(page, "p6-running");
  // running it again sends nothing new: the step already happened
  await post(request, "/api/studio/sequences", { op: "run" });
  expect(((await getJson(request, "/api/studio/messaging")).outbox as { to: string }[]).filter((o) => o.to.startsWith("p6flow"))).toHaveLength(4);
});

test("a logged reply stops the sequence; suppression stops it and cancels the queued step", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/sequences?sequence=${seqId}&status=active`);
  await page.getByRole("button", { name: "Log a reply from P6Flow Business 1" }).click();
  const dialog = page.getByRole("dialog", { name: /Log a reply from P6Flow Business 1/ });
  await dialog.getByLabel("What did they say?").fill("Interested, call me");
  await dialog.getByRole("button", { name: "Log reply" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("The sequence was stopped");
  await page.getByRole("button", { name: "Stopped", exact: true }).click();
  const row = page.getByRole("row", { name: /P6Flow Business 1/ });
  await expect(row).toContainText("Stopped");
  await expect(row).toContainText("replied");

  // hold a fresh lead's day-0 email as "scheduled": it cannot go out outside the send window
  const e = await pitchedLead(request, 5);
  const hour = new Date().getUTCHours();
  const [from, to] = hour < 22 ? [hour + 1, hour + 2] : [0, 1];
  await post(request, "/api/studio/messaging", settings({ windowStart: from, windowEnd: to }));
  const quick = await post(request, "/api/studio/sequences", {
    op: "save",
    name: "P6 same day",
    steps: [
      { channel: "email", delay_days: 0, template_id: "default-email-first" },
      { channel: "email", delay_days: 2, template_id: "default-email-followup" },
    ],
  });
  await post(request, "/api/studio/sequences", { op: "enroll", sequenceId: quick.id, ids: [e] });
  await post(request, "/api/studio/sequences", { op: "approve", sequenceId: quick.id });
  await post(request, "/api/studio/sequences", { op: "run" });
  const queued = await getJson(request, `/api/studio/messages?lead=${e}&status=scheduled`);
  expect(queued.messages).toHaveLength(1);
  await page.goto(`/studio/outbox?status=approved,scheduled&lead=${e}`);
  await expect(page.getByText("P6Flow Business 5").first()).toBeVisible();
  await expect(page.getByText(/Scheduled/i).first()).toBeVisible();
  await shot(page, "p6-scheduled");
  // the owner suppresses the lead: the scheduled step is cancelled and the sequence stops
  await post(request, "/api/studio/leads", { op: "bulk", action: "suppress", ids: [e] });
  expect((await getJson(request, `/api/studio/messages?lead=${e}&status=cancelled`)).messages).toHaveLength(1);
  await post(request, "/api/studio/messaging", settings());
  await post(request, "/api/studio/sequences", { op: "run" });
  const sent = (await getJson(request, "/api/studio/messaging")).outbox as { to: string }[];
  expect(sent.some((o) => o.to === "p6flow5@example.test")).toBe(false);
  await page.goto(`/studio/sequences?sequence=${quick.id}&status=stopped`);
  await expect(page.getByRole("row", { name: /P6Flow Business 5/ })).toContainText("Do not contact");
});

test("global pause blocks the worker and is visible; resume restores it", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/sequences");
  const toast = page.getByRole("region", { name: "Notifications" });
  const pause = page.getByRole("button", { name: "Pause automatic sending" });
  await pause.focus();
  await page.keyboard.press("Enter");
  await expect(toast).toContainText("Automatic sending paused");
  const resume = page.getByRole("button", { name: "Resume automatic sending" });
  await expect(resume).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".sq-worker")).toContainText("Nothing is scheduled or sent");
  await expect(page.getByRole("button", { name: "Check due steps now" })).toBeDisabled();
  const r = await post(request, "/api/studio/sequences", { op: "run" });
  expect(r.result.skipped).toBe("paused");
  // the dashboard warns as well
  await page.goto("/studio");
  await expect(page.getByText("Automatic sending is paused").first()).toBeVisible();
  await shot(page, "p6-paused");
  await page.goto("/studio/sequences");
  await page.getByRole("button", { name: "Resume automatic sending" }).click();
  await expect(toast).toContainText("Automatic sending resumed");
  expect((await getJson(request, "/api/studio/sequences")).worker.paused).toBe(false);
  // an enrolled but unapproved lead gets nothing, even after the worker runs
  const f = await pitchedLead(request, 6);
  await post(request, "/api/studio/sequences", { op: "enroll", sequenceId: seqId, ids: [f] });
  await post(request, "/api/studio/sequences", { op: "run" });
  expect((await getJson(request, `/api/studio/messages?lead=${f}&status=all`)).messages).toHaveLength(0);
});

test("reduced motion: builder transitions are switched off", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/sequences?sequence=${seqId}`);
  const step = page.getByRole("list", { name: "Steps" }).getByRole("listitem").first();
  await expect(step).toBeVisible();
  expect(await step.evaluate((el) => getComputedStyle(el).transitionDuration)).toMatch(/^0s(, 0s)*$/);
});
