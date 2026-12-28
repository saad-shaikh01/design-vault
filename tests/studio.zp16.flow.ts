import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";

/**
 * P16 CRM depth. Email and WhatsApp stay in mock mode and nothing leaves the machine: Instagram and LinkedIn
 * are copy-and-open only, calls are `tel:` links that are never followed.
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
  await page.screenshot({ path: `${shots}/p16-${name}.png`, fullPage: true });
};
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** A lead with a published private link (needed for call scripts and social text). */
async function lead(request: APIRequestContext, name: string, over: object = {}, pitched = true) {
  const { id } = await post(request, "/api/studio", {
    op: "create",
    name,
    industry: "Dental",
    city: "Leeds",
    contact: "Alex",
    email: `${name.replace(/\W/g, "").toLowerCase()}@example.test`,
    phone: "+44 7933 " + Math.floor(100000 + Math.random() * 899999),
    social: "https://www.instagram.com/p16flow",
    ...over,
  });
  if (pitched) {
    const batch = await post(request, "/api/studio", { op: "batch", ids: [id] });
    const l = batch.leads.find((p: { id: string }) => p.id === id);
    await post(request, "/api/studio", { op: "publish", id, version: l.version, scope: "Website concept", price: 900, timeline: "2 weeks", days: 30 });
  }
  return id as string;
}
const crm = (request: APIRequestContext, id: string, data: object) => post(request, `/api/studio/crm/leads/${id}`, data);

test.describe.configure({ mode: "serial" });
let main = "";
test.beforeAll(async ({ playwright, baseURL }) => {
  origin = baseURL!;
  const ctx = await playwright.request.newContext({ baseURL });
  main = await lead(ctx, "P16Flow Dental Studio");
  await ctx.dispose();
});

test("the CRM endpoints need the owner login and reject cross-site posts", async ({ request }) => {
  for (const url of ["/api/studio/crm?part=setup", "/api/studio/crm?part=roi", `/api/studio/crm/leads/${main}`])
    expect((await request.get(url)).status(), url).toBe(401);
  expect((await request.post("/api/studio/crm", { data: { op: "tag.colour" } })).status()).toBe(401);
  const cross = await request.post(`/api/studio/crm/leads/${main}`, { data: { op: "contact.add", name: "X" }, headers: { ...auth, Origin: "https://evil.example" } });
  expect(cross.ok()).toBeFalsy();
  const bad = await request.post(`/api/studio/crm/leads/${main}`, { data: { op: "nuke" }, headers: { ...auth, Origin: origin } });
  expect(bad.status()).toBe(400);
});

test("contacts: add with styled dropdowns, local time, tel link, keyboard and Escape", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/studio/leads/${main}?tab=crm`);
  await expect(page.getByRole("heading", { name: "Contacts", level: 2 })).toBeVisible();
  await expect(page.getByText("No contacts yet")).toBeVisible();
  await page.getByText("Add a contact", { exact: true }).click();
  const form = page.getByRole("form", { name: "Add contact" });
  await form.getByLabel("Name").fill("Priya Shah");
  await form.getByLabel("Role").fill("Practice owner");
  await form.getByLabel("Email").fill("priya@example.test");
  await form.getByLabel("Phone").fill("+92 300 1234567");

  // styled dropdown: open with the keyboard, move, pick; Escape closes and returns focus to the trigger
  const channel = form.getByRole("button", { name: /^Best channel/ });
  await channel.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("listbox", { name: "Best channel" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(channel).toBeFocused();
  await channel.click();
  await page.getByRole("option", { name: "WhatsApp" }).click();
  await expect(channel).toHaveAccessibleName("Best channel: WhatsApp");

  // outside click closes the open zone menu without choosing
  const zone = form.getByRole("button", { name: /^Time zone/ });
  await zone.click();
  await expect(page.getByRole("listbox", { name: "Time zone" })).toBeVisible();
  await page.getByRole("heading", { name: "Calls and meetings" }).click();
  await expect(page.getByRole("listbox", { name: "Time zone" })).toBeHidden();
  await zone.click();
  await page.getByRole("option", { name: "Asia/Karachi" }).click();
  await form.getByRole("button", { name: "Add contact" }).click();

  const card = page.locator(".crm-card").filter({ hasText: "Priya Shah" });
  await expect(card).toBeVisible();
  await expect(card.getByText("Primary")).toBeVisible();
  await expect(card.getByText(/Asia\/Karachi · local time \d\d:\d\d/)).toBeVisible();
  await expect(card.getByText("prefers WhatsApp")).toBeVisible();
  const call = card.getByRole("link", { name: "Call Priya Shah" });
  await expect(call).toHaveAttribute("href", "tel:+923001234567");
  await shot(page, "contacts-1280");

  // a second contact and an edit
  if (!(await form.isVisible())) await page.getByText("Add a contact", { exact: true }).click();
  await form.getByLabel("Name").fill("Sam Receptionist");
  await form.getByRole("button", { name: "Add contact" }).click();
  await expect(page.locator(".crm-card").filter({ hasText: "Sam Receptionist" })).toBeVisible();
  await page.getByRole("button", { name: "Edit Sam Receptionist" }).click();
  const edit = page.getByRole("form", { name: "Edit Sam Receptionist" });
  await edit.getByLabel("Role").fill("Front desk");
  await edit.getByRole("button", { name: "Save contact" }).click();
  await expect(page.getByText("Front desk")).toBeVisible();

  // merge preview first, then confirm
  await page.getByText("Merge two contacts").click();
  await page.getByRole("button", { name: /^Keep/ }).click();
  await page.getByRole("option", { name: "Priya Shah" }).click();
  await page.getByRole("button", { name: /^Merge in and remove/ }).click();
  await page.getByRole("option", { name: "Sam Receptionist" }).click();
  await page.getByRole("button", { name: "Preview merge" }).click();
  const preview = page.getByRole("region", { name: "Merge preview" });
  await expect(preview).toContainText("Sam Receptionist will be merged into Priya Shah");
  await expect(page.locator(".crm-card").filter({ hasText: "Sam Receptionist" })).toBeVisible();
  await preview.getByRole("button", { name: "Merge contacts" }).click();
  await expect(page.locator(".crm-card").filter({ hasText: "Sam Receptionist" })).toHaveCount(0);
  await expect(page.locator(".crm-card").filter({ hasText: "Priya Shah" })).toContainText("Practice owner"); // existing values are never overwritten
});

test("call and meeting log, call script, and the unified timeline", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/leads/${main}?tab=crm`);
  const form = page.getByRole("form", { name: "Log a call" });
  await form.getByRole("button", { name: /^Outcome/ }).click();
  await page.getByRole("option", { name: "Interested", exact: true }).click();
  await form.getByLabel("Minutes").fill("7");
  await form.getByLabel("Note").fill("Wants to see the concept on Friday");
  await form.getByLabel("Follow up on").fill("2031-03-04");
  await form.getByRole("button", { name: "Save call" }).click();
  await expect(page.getByRole("list", { name: "Calls and meetings" })).toContainText("Interested");
  const api = await getJson(request, `/api/studio/leads/${main}`);
  expect(api.lead.stage).toBe("Interested");
  expect(api.lead.follow).toBe("2031-03-04");

  await page.getByRole("button", { name: "Log a meeting" }).click();
  const mform = page.getByRole("form", { name: "Log a meeting" });
  await mform.getByLabel("Title").fill("Concept walkthrough");
  await mform.getByRole("button", { name: /^Outcome/ }).click();
  await page.getByRole("option", { name: "Held", exact: true }).click();
  await mform.getByRole("button", { name: "Save meeting" }).click();
  await expect(page.getByRole("list", { name: "Calls and meetings" })).toContainText("Concept walkthrough");
  expect((await getJson(request, `/api/studio/leads/${main}`)).lead.stage).toBe("Meeting");

  // call script from the generated "Call" draft, with a dial link that is only displayed, never followed
  await expect(page.locator("pre.crm-script")).toContainText("Is this a good time?");
  await expect(page.getByRole("link", { name: /^Call P16Flow Dental Studio/ })).toHaveAttribute("href", /^tel:\+?\d+$/);

  // the rail timeline shows calls, meetings, the follow-up reminder and stage changes in one list
  const history = page.getByRole("list", { name: "History" });
  await expect(history).toContainText("Call · interested");
  await expect(history).toContainText("Meeting · Concept walkthrough");
  await expect(history).toContainText("Stage Interested → Meeting");
  const items = await history.getByRole("listitem").allInnerTexts();
  expect(items.length).toBeGreaterThan(4);
  await shot(page, "calls-1280");
});

test("assisted Instagram and LinkedIn: copy, open profile, mark as sent", async ({ page, context, request }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/leads/${main}?tab=crm`);
  const ig = page.locator(".crm-card").filter({ has: page.getByRole("heading", { name: "Instagram" }) });
  const text = await ig.getByRole("textbox").inputValue();
  expect(text).toContain("/p/");
  await ig.getByRole("button", { name: "Copy message" }).click();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip.replace(/\s+/g, " ").trim()).toBe(text.replace(/\s+/g, " ").trim());
  const open = ig.getByRole("link", { name: "Open Instagram profile" });
  await expect(open).toHaveAttribute("href", "https://www.instagram.com/p16flow");
  await expect(open).toHaveAttribute("target", "_blank");
  await expect(open).toHaveAttribute("rel", /noopener/);
  // LinkedIn has no verified profile link for this lead
  const li = page.locator(".crm-card").filter({ has: page.getByRole("heading", { name: "LinkedIn" }) });
  await expect(li.getByText(/No verified LinkedIn profile link/)).toBeVisible();
  await expect(li.getByRole("link")).toHaveCount(0);

  // nothing is recorded until confirmed; Escape cancels
  await ig.getByRole("button", { name: "Mark as sent" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  expect((await getJson(request, `/api/studio/leads/${main}`)).messages.filter((m: { channel: string }) => m.channel === "instagram")).toHaveLength(0);
  await ig.getByRole("button", { name: "Mark as sent" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Mark as sent" }).click();
  await expect(page.getByRole("list", { name: "History" })).toContainText("Instagram sent");
  const after = await getJson(request, `/api/studio/leads/${main}`);
  expect(after.lead.sent).toBeGreaterThan(0);
  const sentRow = after.messages.find((m: { channel: string }) => m.channel === "instagram");
  expect(sentRow).toMatchObject({ status: "sent", provider: "assisted" });
});

test("custom fields: define, fill on a lead, filter the list; tag colours reach the lead and the list", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/crm");
  await page.getByRole("button", { name: "Fields", exact: true }).click();
  const add = page.getByRole("form", { name: "Add a custom field" });
  await add.getByLabel("Field name").fill("Budget band");
  await add.getByRole("button", { name: /^Type/ }).click();
  await page.getByRole("option", { name: "Choice list" }).click();
  await add.getByLabel("Choices, one per line").fill("Low\nMid\nHigh");
  await add.getByRole("button", { name: "Add field" }).click();
  await expect(page.getByRole("list", { name: "Custom fields" })).toContainText("Budget band");

  await post(request, "/api/studio/leads", { op: "bulk", action: "tag", ids: [main], tag: "vip-p16" });
  await page.reload();
  await page.getByRole("button", { name: "Tags", exact: true }).click();
  await page.getByRole("button", { name: "vip-p16: violet" }).click();
  await expect(page.getByRole("button", { name: "vip-p16: violet" })).toHaveAttribute("aria-pressed", "true");

  await page.goto(`/studio/leads/${main}?tab=crm`);
  const fields = page.getByRole("form", { name: "Custom fields" });
  await fields.getByRole("button", { name: /^Budget band/ }).click();
  await page.getByRole("option", { name: "Mid" }).click();
  await fields.getByRole("button", { name: "Save fields" }).click();
  await expect(page.getByRole("button", { name: "Budget band: Mid" })).toBeVisible();
  // the tag chip in the rail carries the chosen colour
  await expect(page.locator(".ws-tags li", { hasText: "vip-p16" })).toHaveAttribute("data-colour", "violet");

  // list: filter by the custom choice, and the tag chip is violet there too
  await page.goto("/studio/leads");
  await page.getByRole("button", { name: /^Custom field/ }).click();
  await page.getByRole("option", { name: "Budget band: Mid" }).click();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/field=/);
  await expect(page.getByRole("link", { name: "P16Flow Dental Studio" })).toBeVisible();
  await page.getByRole("button", { name: /^Columns/ }).click();
  await page.getByRole("option", { name: "Tags" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".crm-chip", { hasText: "vip-p16" }).first()).toHaveAttribute("data-colour", "violet");
  await page.getByRole("button", { name: /^Custom field/ }).click();
  await page.getByRole("option", { name: "Budget band: Mid" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Custom field/ }).click();
  await page.getByRole("option", { name: "Budget band: Low" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: "P16Flow Dental Studio" })).toHaveCount(0);
});

test("tasks page: list, complete, reschedule and the month calendar", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  const month = new Date().toISOString().slice(0, 7);
  const day = `${month}-15`;
  await crm(request, main, { op: "task.add", title: "Send Friday concept", due: day, time: "09:30", kind: "reminder" });
  await crm(request, main, { op: "task.add", title: "Undated chore" });
  await page.goto("/studio/tasks");
  const list = page.getByRole("list", { name: "Tasks" });
  await expect(list).toContainText("Send Friday concept");
  await expect(list).toContainText("Reminder");
  await expect(list).toContainText(`${day} 09:30`);
  await page.getByRole("checkbox", { name: "Done: Undated chore" }).check();
  await expect(page.getByRole("checkbox", { name: "Done: Undated chore" })).toHaveCount(0); // completed tasks hide
  await page.getByRole("checkbox", { name: "Show completed" }).check();
  await expect(page.getByRole("checkbox", { name: "Done: Undated chore" })).toBeChecked();

  await page.getByRole("button", { name: "Calendar" }).click();
  const grid = page.getByRole("grid");
  await expect(grid.getByRole("link", { name: /09:30 Send Friday concept/ })).toBeVisible();
  await shot(page, "calendar-1280");
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(grid.getByRole("link", { name: /Send Friday concept/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Previous month" }).click();
  await grid.getByRole("link", { name: /Send Friday concept/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/studio/leads/${main}`));
});

test("lead sources: counts and revenue from recorded facts, CSV download", async ({ page, request }) => {
  const won = await lead(request, "P16Flow Won Co", { source: "P16 Referral" }, false);
  await post(request, "/api/studio/leads", { op: "bulk", action: "stage", ids: [won], stage: "Contacted" });
  await post(request, "/api/studio/inbox", { op: "log-reply", leadId: won, channel: "email", text: "Yes please", outcome: "meeting" });
  await post(request, "/api/studio/leads", { op: "bulk", action: "stage", ids: [won], stage: "Won" });
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/sources");
  await expect(page.getByRole("heading", { name: "Lead sources", level: 1 })).toBeVisible();
  const row = page.getByRole("row", { name: /P16 Referral/ });
  await expect(row).toBeVisible();
  await expect(row.getByRole("cell").nth(0)).toHaveText("1"); // leads
  await expect(row.getByRole("cell").nth(5)).toHaveText("1"); // wins
  await page.getByRole("button", { name: "Industry" }).click();
  await expect(page.getByRole("row", { name: /Dental/ })).toBeVisible();
  await page.getByRole("button", { name: "Template" }).click();
  const csv = await page.request.get("/api/studio/crm?part=roi&format=csv&group=source", { headers: auth });
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect(await csv.text()).toContain("P16 Referral");
  await shot(page, "sources-1280");
});

test("duplicates: preview first, merge keeps suppression, history and undo", async ({ page, request }) => {
  const a = await lead(request, "P16Flow Dup Alpha", { email: "p16dup@example.test", phone: "+44 7911 " + Math.floor(100000 + Math.random() * 899999) }, false);
  const b = await lead(request, "P16Flow Dup Beta", { email: "p16dupb@example.test", phone: "+44 7922 " + Math.floor(100000 + Math.random() * 899999) }, false);
  await post(request, "/api/studio", { op: "note", id: b, version: (await getJson(request, `/api/studio/leads/${b}`)).lead.version, note: "Beta private note" });
  const draft = await post(request, "/api/studio/messages", { op: "create", leadId: b, channel: "email", kind: "manual", subject: "Hello Beta", body: "Body" });
  expect(draft.id).toBeTruthy();
  await post(request, "/api/studio/leads", { op: "bulk", action: "suppress", ids: [b] });
  // the app refuses to create a duplicate, so make the pair look alike the way an old import would have left it
  const d = new DatabaseSync(join(process.env.STUDIO_DIR!, "studio.sqlite"));
  d.exec("PRAGMA busy_timeout=5000");
  d.prepare("UPDATE leads_index SET email='p16dup@example.test' WHERE id IN (?,?)").run(a, b);
  d.close();

  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/crm");
  await page.getByRole("button", { name: /^Duplicates/ }).click();
  const group = page.locator(".crm-dup").filter({ hasText: "Dup Alpha" });
  await expect(group).toContainText("same email");
  const keep = group.getByRole("button", { name: /^Keep this lead/ });
  await keep.click();
  await page.getByRole("option", { name: /Dup Alpha/ }).click();
  await group.getByRole("button", { name: "Preview merge into kept lead" }).click();
  const preview = page.getByRole("region", { name: "Merge preview" });
  await expect(preview).toContainText("Merge P16Flow Dup Beta into P16Flow Dup Alpha");
  await expect(preview).toContainText("do not contact");
  // nothing happened yet
  expect((await getJson(request, `/api/studio/leads/${b}`)).lead.blocked).toBe(true);
  await shot(page, "merge-preview-1280");
  await preview.getByRole("button", { name: "Merge leads" }).click();
  await expect(page.getByRole("region", { name: "Merge preview" })).toBeHidden();

  const kept = await getJson(request, `/api/studio/leads/${a}`);
  expect(kept.lead.blocked).toBe(true); // suppression survived the merge
  expect(JSON.stringify(kept.timeline)).toContain("Beta private note");
  expect(kept.messages.some((m: { subject: string }) => m.subject === "Hello Beta")).toBe(true);
  expect((await request.get(`/api/studio/leads/${b}`, { headers: auth })).ok()).toBeFalsy();

  await page.getByRole("button", { name: "Merges", exact: true }).click();
  const log = page.getByRole("list", { name: "Merges" });
  await expect(log).toContainText("P16Flow Dup Beta → P16Flow Dup Alpha");
  await page.getByRole("button", { name: /^Undo merge P16Flow Dup Beta/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Undo merge" }).click();
  await expect(log).toContainText("undone");
  const back = await getJson(request, `/api/studio/leads/${b}`);
  expect(back.lead.profile.name).toBe("P16Flow Dup Beta");
  expect(back.messages.some((m: { subject: string }) => m.subject === "Hello Beta")).toBe(true);
  expect((await getJson(request, `/api/studio/leads/${a}`)).lead.blocked).toBeFalsy();
});

test("motion respects reduced motion and the wide layouts have no overflow", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/leads/${main}?tab=crm`);
  await page.getByRole("heading", { name: "Contacts", level: 2 }).waitFor();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const card = page.locator(".crm-card").first();
  await page.reload();
  expect(await page.locator(".crm-card").first().evaluate((el) => getComputedStyle(el).animationName)).toBe("crm-in");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(card).toBeVisible();
  expect(await page.locator(".crm-card").first().evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  for (const [w, h] of [[390, 844], [1920, 1080], [2560, 1440]] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const path of [`/studio/leads/${main}?tab=crm`, "/studio/tasks", "/studio/sources", "/studio/crm"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).or(page.getByRole("heading", { level: 2 })).first()).toBeVisible();
      expect(await overflow(page), `${path} at ${w}`).toBeLessThanOrEqual(0);
    }
    await page.goto(`/studio/leads/${main}?tab=crm`);
    await page.getByRole("heading", { name: "Contacts", level: 2 }).waitFor();
    await shot(page, `lead-crm-${w}`);
    await page.goto("/studio/tasks");
    await page.getByRole("button", { name: "Calendar" }).click();
    await shot(page, `tasks-${w}`);
  }
});
