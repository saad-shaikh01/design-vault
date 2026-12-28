import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

/**
 * P10 lead sourcing. No real provider is ever contacted: the server runs with STUDIO_SOURCING_PROVIDER=mock (fixtures), the
 * CSV comes from pasted text, and the website check is only pointed at a loopback address, which must be refused before any request.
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
const csv = [
  "Business name,Town,Mail",
  "Fresh One Bakery,Leeds,one@fresh-one.test",
  "Fresh Two Bakery,Leeds,two@fresh-two.test",
  "P10 Already Here,Leeds,",
  ",Leeds,x@y.test",
  "Broken Mail Co,Leeds,not-an-email",
].join("\n");

test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ playwright, baseURL }) => {
  origin = baseURL!;
  const ctx = await playwright.request.newContext({ baseURL });
  await post(ctx, "/api/studio", { op: "create", name: "P10 Already Here", industry: "Cafe", city: "Leeds", phone: "07700 900710", email: "here@p10.test" });
  await ctx.dispose();
});

test("import a CSV: map columns, preview with errors and duplicates, send to review, approve into leads", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/sourcing?tab=import");
  const toast = page.getByRole("region", { name: "Notifications" });
  await page.getByRole("button", { name: "Paste CSV text" }).click();
  await page.getByLabel("CSV text").fill(csv);
  await page.getByRole("button", { name: "Read the file" }).click();
  await expect(page.getByRole("heading", { name: "Match your columns" })).toBeVisible();
  await expect(page.getByText("5 rows found")).toBeVisible();
  // the suggested columns are shown in the styled dropdowns
  await expect(page.getByRole("button", { name: /^Column for Business name/ })).toContainText("Business name");
  await expect(page.getByRole("button", { name: /^Column for City/ })).toContainText("Town");
  // styled dropdown: keyboard open, Escape closes and returns focus, outside click closes
  const industry = page.getByRole("button", { name: /^Column for Industry/ });
  await industry.focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("listbox", { name: "Column for Industry" });
  await expect(list).toBeVisible();
  await expect(list.getByRole("option")).toHaveCount(4); // not in the file + three columns
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(industry).toBeFocused();
  await industry.click();
  await expect(list).toBeVisible();
  await page.getByRole("heading", { name: "Match your columns" }).click();
  await expect(list).toBeHidden();
  await page.getByLabel("Industry when the column is empty").fill("Bakery");
  // preview: 2 new, 1 duplicate of an existing lead, 2 rows with errors
  const check = page.getByRole("heading", { name: "Check before sending to review" });
  await expect(check).toBeVisible();
  await expect(page.getByText("2 new", { exact: true })).toBeVisible();
  await expect(page.getByText("1 duplicates")).toBeVisible();
  await expect(page.getByText("2 with errors")).toBeVisible();
  await expect(page.getByText(/Line 5, name: Business name is missing/)).toBeVisible();
  await expect(page.getByText(/Line 6, email/)).toBeVisible();
  await page.getByText("1 already known (skipped)").click();
  await expect(page.getByText(/Line 4: P10 Already Here — Duplicate: same name and city as lead/)).toBeVisible();
  await shot(page, "p10-import-preview");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download the error report" }).click()]);
  expect(download.suggestedFilename()).toBe("import-errors.csv");
  // nothing was stored by previewing
  expect((await getJson(request, "/api/studio/sourcing?section=review")).counts.pending).toBe(0);
  await page.getByRole("button", { name: "Send 2 to the review queue" }).click();
  await expect(toast).toContainText("2 sent to review · 1 duplicates skipped · 2 rows with errors");
  await page.getByRole("button", { name: "Open the review queue" }).click();
  await expect(page).toHaveURL(/\/studio\/sourcing$/);
  const items = page.getByRole("list", { name: /To review/ });
  await expect(items.getByRole("listitem")).toHaveCount(2);
  await expect(items).toContainText("Fresh One Bakery");
  await expect(items).toContainText("Bakery · Leeds");
  await shot(page, "p10-review");
  // bulk add one: the confirmation states the count and can be dismissed with Escape
  await page.getByRole("checkbox", { name: "Select Fresh One Bakery" }).check();
  await page.getByRole("button", { name: "Add 1 to leads" }).click();
  const dialog = page.getByRole("dialog", { name: "Add 1 business to your leads?" });
  await expect(dialog).toContainText("Nothing is sent to them");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect((await getJson(request, "/api/studio/leads?q=Fresh+One")).total ?? 0).toBe(0);
  await page.getByRole("button", { name: "Add 1 to leads" }).click();
  await dialog.getByRole("button", { name: "Add 1", exact: true }).click();
  await expect(toast).toContainText("1 added to leads");
  await expect(items.getByRole("listitem")).toHaveCount(1);
  // single reject with undo
  await page.getByRole("button", { name: "Reject Fresh Two Bakery" }).click();
  await page.getByRole("dialog", { name: /Reject 1 suggestion/ }).getByRole("button", { name: "Reject 1" }).click();
  await expect(toast).toContainText("1 rejected");
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("list", { name: /To review/ })).toContainText("Fresh Two Bakery");
  await page.getByRole("button", { name: "Add Fresh Two Bakery to leads" }).click();
  await page.getByRole("dialog", { name: "Add 1 business to your leads?" }).getByRole("button", { name: "Add 1", exact: true }).click();
  await expect(page.getByText("The review queue is empty")).toBeVisible();
  await page.goto("/studio/leads?q=Bakery");
  await expect(page.getByRole("link", { name: "Fresh One Bakery" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Fresh Two Bakery" })).toBeVisible();
  await expect(page.getByRole("link", { name: "P10 Already Here" })).toHaveCount(0);
  // added tab remembers where each came from
  await page.goto("/studio/sourcing?status=added");
  await expect(page.getByRole("link", { name: "Open lead Fresh One Bakery" })).toBeVisible();
});

test("saved search: create, run with the cost dialog, new businesses land in the review queue only", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/sourcing?tab=searches");
  const toast = page.getByRole("region", { name: "Notifications" });
  await expect(page.getByText("Fixtures only: no network, nothing billed.")).toBeVisible();
  await page.getByRole("button", { name: "New saved search" }).click();
  const form = page.getByRole("form", { name: "New saved search" });
  await form.getByLabel("Name").fill("Leeds dentists");
  await form.getByLabel("Industry").fill("Dental");
  await form.getByLabel("City and country").fill("Leeds");
  const repeat = form.getByRole("button", { name: /^Repeat/ });
  await repeat.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("option", { name: "Every 2 weeks" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(repeat).toBeFocused();
  await form.getByRole("button", { name: "Save search" }).click();
  await expect(toast).toContainText("Search saved");
  const card = page.getByRole("listitem").filter({ hasText: "Leeds dentists" });
  await expect(card).toContainText("Runs every week");
  await expect(card).toContainText("last run never");
  const before = (await getJson(request, "/api/studio/sourcing?section=review")).counts.pending;
  await card.getByRole("button", { name: "Run Leeds dentists now" }).click();
  const dialog = page.getByRole("dialog", { name: "Run “Leeds dentists” now?" });
  await expect(dialog).toContainText("no request is billed");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect((await getJson(request, "/api/studio/sourcing?section=review")).counts.pending).toBe(before);
  await card.getByRole("button", { name: "Run Leeds dentists now" }).click();
  await dialog.getByRole("button", { name: "Run now" }).click();
  await expect(toast).toContainText("5 new for review");
  await expect(card).toContainText("5 new of 5 found");
  // running again finds nothing new
  await card.getByRole("button", { name: "Run Leeds dentists now" }).click();
  await dialog.getByRole("button", { name: "Run now" }).click();
  await expect(toast).toContainText("0 new for review (5 already known)");
  const after = await getJson(request, "/api/studio/sourcing?section=review");
  expect(after.counts.pending).toBe(before + 5);
  expect((await getJson(request, "/api/studio/leads?q=Sample")).total ?? 0).toBe(0); // nothing went straight to leads
  await card.getByRole("button", { name: "Pause Leeds dentists" }).click();
  await expect(card).toContainText("Paused");
  await card.getByRole("button", { name: "Delete Leeds dentists" }).click();
  await page.getByRole("dialog", { name: /Delete “Leeds dentists”/ }).getByRole("button", { name: "Delete search" }).click();
  await expect(page.getByText("No saved searches yet")).toBeVisible();
  await shot(page, "p10-searches");
});

test("duplicates: groups, per-field choice, merge keeps both histories, dismiss", async ({ page, request }) => {
  // two leads that share a phone number cannot be created through the intake (it refuses duplicates), so seed them
  process.env.STUDIO_DIR = process.env.STUDIO_TEST_DIR;
  const { add, get, save, closeDb } = await import("../lib/studio/store");
  const { profile } = await import("../lib/studio/model");
  const [a, b, c, d] = add(
    [
      profile.parse({ name: "Twin Plumbing", city: "Leeds", phone: "+447700901801", email: "twin@p10.test", state: "Missing" }),
      profile.parse({ name: "Twin Plumbing Ltd", city: "Leeds", phone: "+44 7700 901801", website: "https://twin-plumbing.test", services: "Boilers", state: "Existing" }),
      profile.parse({ name: "Pair Left", city: "York", phone: "+447700901802", state: "Missing" }),
      profile.parse({ name: "Pair Right", city: "Bath", phone: "+447700901802", state: "Missing" }),
    ],
    false,
  );
  const la = get(a);
  la.events.unshift({ date: "2026-02-01T10:00:00Z", text: "P10 note on the first twin" });
  save(la);
  const lb = get(b);
  lb.events.unshift({ date: "2026-02-02T10:00:00Z", text: "P10 note on the second twin" });
  save(lb);
  closeDb();
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/sourcing?tab=duplicates");
  const toast = page.getByRole("region", { name: "Notifications" });
  await expect(page.getByRole("status").filter({ hasText: "2 groups to check" })).toBeVisible();
  const twins = page.getByRole("listitem").filter({ hasText: "Twin Plumbing Ltd" });
  await expect(twins).toContainText("same phone number");
  await shot(page, "p10-duplicates");
  await twins.getByRole("radio", { name: "Keep Twin Plumbing", exact: true }).check();
  // the second twin has the website and services; the first has the email: choose each field's value
  await twins.getByRole("radio", { name: "Website from Twin Plumbing Ltd" }).check();
  await twins.getByRole("button", { name: /^Merge into “Twin Plumbing”/ }).click();
  const dialog = page.getByRole("dialog", { name: /Merge 2 leads into “Twin Plumbing”/ });
  await expect(dialog).toContainText("Twin Plumbing Ltd will be deleted");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect((await getJson(request, `/api/studio/leads/${b}`)).lead.id).toBe(b); // still there
  await twins.getByRole("button", { name: /^Merge into “Twin Plumbing”/ }).click();
  await dialog.getByRole("button", { name: "Merge leads" }).click();
  await expect(toast).toContainText("Merged into Twin Plumbing");
  const merged = (await getJson(request, `/api/studio/leads/${a}`)).lead;
  expect(merged.profile).toMatchObject({ name: "Twin Plumbing", website: "https://twin-plumbing.test", email: "twin@p10.test", services: "Boilers" });
  const notes = merged.events.map((e: { text: string }) => e.text).join("|");
  expect(notes).toContain("P10 note on the first twin");
  expect(notes).toContain("P10 note on the second twin");
  const gone = await request.get(`/api/studio/leads/${b}`, { headers: auth });
  expect(gone.ok()).toBeFalsy();
  // the other pair is dismissed as different businesses and does not come back
  const pair = page.getByRole("listitem").filter({ hasText: "Pair Right" });
  await pair.getByRole("button", { name: "These are different businesses" }).click();
  await expect(toast).toContainText("Marked as different businesses");
  await expect(page.getByText("No duplicates found")).toBeVisible();
  await page.reload();
  await expect(page.getByText("No duplicates found")).toBeVisible();
  expect(c && d).toBeTruthy();
});

test("scoring: editable weights, validation, explanation on the lead, reset", async ({ page, request }) => {
  const { id } = await post(request, "/api/studio", { op: "create", name: "P10 Score Co", industry: "Roofing", city: "Hull", phone: "07700 900820" });
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/leads/" + id);
  const why = page.getByRole("list", { name: "Why this score" });
  await expect(why).toContainText("+15 Has contact details");
  await page.goto("/studio/settings");
  const section = page.getByRole("region", { name: "Lead scoring" });
  const toast = page.getByRole("region", { name: "Notifications" });
  const noContact = section.getByLabel("No contact details");
  await expect(noContact).toBeVisible();
  const save = section.getByRole("button", { name: "Save weights" });
  await expect(save).toBeDisabled();
  await noContact.fill("99");
  await expect(section.getByRole("alert")).toContainText("whole numbers");
  await expect(save).toBeDisabled();
  await noContact.fill("-15");
  const hasContact = section.getByLabel("Has phone or email");
  await hasContact.fill("30");
  await expect(save).toBeEnabled();
  await save.click();
  const dialog = page.getByRole("dialog", { name: "Save these scoring weights?" });
  await expect(dialog).toContainText("scored again");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await save.click();
  await dialog.getByRole("button", { name: "Save and re-score" }).click();
  await expect(toast).toContainText("Scoring saved");
  await page.goto("/studio/leads/" + id);
  await expect(page.getByRole("list", { name: "Why this score" })).toContainText("+30 Has contact details");
  await expect(page.getByText(/· 30\/100|· 65\/100|\/100/).first()).toBeVisible();
  await shot(page, "p10-lead-insight");
  await page.goto("/studio/settings");
  await section.getByRole("button", { name: "Reset to defaults" }).click();
  await page.getByRole("dialog", { name: "Reset scoring to the defaults?" }).getByRole("button", { name: "Reset" }).click();
  await expect(toast).toContainText("Scoring reset");
  await page.goto("/studio/leads/" + id);
  await expect(page.getByRole("list", { name: "Why this score" })).toContainText("+15 Has contact details");
});

test("website check refuses private addresses before any request is made", async ({ page, request }) => {
  const { id } = await post(request, "/api/studio", { op: "create", name: "P10 Loopback Co", city: "Hull", phone: "07700 900830", website: "http://127.0.0.1:9/" });
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/leads/" + id);
  await page.getByRole("button", { name: "Check website" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText(/standard web ports|public websites/);
  await expect(page.getByText("Not checked yet.")).toBeVisible();
});

test("reduced motion switches the review animation off; no horizontal overflow at 320 to 2560", async ({ page, request }) => {
  const ins = await post(request, "/api/studio/sourcing", { op: "inspect", text: "name,city\nP10 Motion Co,Leeds", label: "motion.csv" });
  await post(request, "/api/studio/sourcing", { op: "commit", stage: ins.stage, mapping: ins.suggested });
  await page.context().setHTTPCredentials(owner);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/studio/sourcing");
  const card = page.locator(".sr-card").first();
  await expect(card).toBeVisible();
  expect(await card.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const w of [320, 768, 1440, 1920, 2560])
    for (const path of ["/studio/sourcing", "/studio/sourcing?tab=import", "/studio/sourcing?tab=searches", "/studio/sourcing?tab=duplicates", "/studio/settings"]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over, `${path} at ${w}`).toBeLessThanOrEqual(0);
    }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio/sourcing?tab=import");
  await shot(page, "p10-import-1440");
});
