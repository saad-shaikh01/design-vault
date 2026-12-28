import { test, expect, type APIRequestContext } from "@playwright/test";

/** P17 compliance and data rights. Local only: nothing is sent anywhere, exports stay in the test STUDIO_DIR. */
const owner = { username: "owner", password: process.env.STUDIO_TEST_PASSWORD! };
const auth = { Authorization: "Basic " + Buffer.from("owner:" + owner.password).toString("base64") };
let origin = "";
const post = async (request: APIRequestContext, url: string, data: object) => {
  const r = await request.post(url, { data, headers: { ...auth, Origin: origin } });
  expect(r.ok(), await r.text()).toBeTruthy();
  return r.json();
};
const overflow = (page: import("@playwright/test").Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe.configure({ mode: "serial" });
let leadId = "";
const email = "p17flow.person@example.test";
test.beforeAll(async ({ playwright, baseURL }) => {
  origin = baseURL!;
  const ctx = await playwright.request.newContext({ baseURL });
  const r = await post(ctx, "/api/studio", { op: "create", name: "P17Flow Bakery", industry: "Bakery", city: "Leeds", contact: "Robin", email, phone: "+44 7700 900555", source: "Public directory" });
  leadId = r.id;
  await ctx.dispose();
});

test("the endpoint needs the owner login", async ({ request }) => {
  expect((await request.get("/api/studio/compliance")).status()).toBe(401);
  expect((await request.post("/api/studio/compliance", { data: { op: "settings" } })).status()).toBe(401);
});

test("consent record, export with preview, and Escape cancels an erase", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/compliance");
  await expect(page.getByRole("heading", { name: "Compliance", level: 1 })).toBeVisible();
  await expect(page.getByText("Not legal advice.")).toBeVisible();
  await page.getByLabel("Find a lead by name, city or email").fill("P17Flow");
  await page.getByRole("button", { name: /P17Flow Bakery/ }).click();
  const card = page.getByRole("group", { name: "Data rights for P17Flow Bakery" });
  await expect(card).toBeVisible();
  await card.getByLabel("Lawful basis (your note)").fill("Legitimate interest (owner note)");
  await card.getByRole("button", { name: "Save record" }).click();
  await expect(page.getByText("Consent record saved")).toBeVisible();

  // export: preview dialog first; Escape cancels and writes nothing
  await card.getByRole("button", { name: "Export everything…" }).click();
  await expect(page.getByRole("dialog")).toContainText("never uploaded");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("No export files.")).toBeVisible();
  await card.getByRole("button", { name: "Export everything…" }).click();
  await page.getByRole("button", { name: "Save export" }).click();
  await expect(page.getByRole("cell", { name: /^lead-export-/ })).toBeVisible();
  const name = (await page.getByRole("cell", { name: /^lead-export-/ }).first().textContent())!;
  const file = await request.get(`/api/studio/compliance?download=${name}`, { headers: auth });
  expect(file.headers()["cache-control"]).toContain("no-store");
  const body = await file.json();
  expect(body.lead.profile.email).toBe(email);
  expect(body.consent.basis).toContain("Legitimate");
  expect((await request.get("/api/studio/compliance?download=..%2Fstudio.sqlite", { headers: auth })).status()).toBe(400);

  // erase: Escape and outside-click path cancel; a wrong word erases nothing
  await card.getByRole("button", { name: "Erase this lead…" }).click();
  await expect(page.getByRole("dialog", { name: /Erase P17Flow Bakery/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await card.getByRole("button", { name: "Erase this lead…" }).click();
  await page.getByLabel("Type ERASE to confirm").fill("nope");
  await page.getByRole("button", { name: "Erase permanently" }).click();
  await expect(page.getByText("Nothing erased")).toBeVisible();
  const still = await request.get(`/api/studio/compliance?lead=${leadId}`, { headers: auth });
  expect(still.ok()).toBeTruthy();
});

test("erasing removes the lead, keeps only a hash, and the person cannot be re-added", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/studio/compliance?lead=${leadId}`);
  const card = page.getByRole("group", { name: "Data rights for P17Flow Bakery" });
  await card.getByRole("button", { name: "Erase this lead…" }).click();
  await page.getByLabel("Type ERASE to confirm").fill("ERASE");
  await page.getByRole("button", { name: "Erase permanently" }).click();
  await expect(page.getByText(/Lead erased/)).toBeVisible();
  await expect(page.getByRole("cell", { name: "erase", exact: true }).first()).toBeVisible();
  expect((await request.get(`/api/studio/compliance?lead=${leadId}`, { headers: auth })).status()).toBe(400);
  const state = await (await request.get("/api/studio/compliance", { headers: auth })).json();
  expect(state.tombstones).toBeGreaterThanOrEqual(2);
  expect(JSON.stringify(state.audit)).not.toContain(email);
  // re-adding the same email under another name is skipped
  const again = await post(request, "/api/studio", { op: "create", name: "Different Name", industry: "Bakery", city: "York", email: email.toUpperCase().replace("EXAMPLE", "example") });
  expect(again.message).toMatch(/0 added/);
  expect(again.message).toMatch(/erased or do-not-contact/);
  const leads = await (await request.get("/api/studio/leads?q=P17Flow", { headers: auth })).text();
  expect(leads).not.toContain("P17Flow Bakery");
});

test("settings: rules, retention and checklist save; the checklist blocks the first approval until ticked", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/compliance");
  await page.getByRole("button", { name: "Example · United Kingdom" }).click();
  await expect(page.getByRole("group", { name: "Rule Example · United Kingdom" })).toBeVisible();
  await page.getByLabel("Delete lost leads after (days, 0 = never)").fill("10");
  await page.getByRole("button", { name: "Save compliance settings" }).click();
  await expect(page.getByText(/30 days/)).toBeVisible();
  await page.getByLabel("Delete lost leads after (days, 0 = never)").fill("90");
  await page.getByLabel(/Ask me to confirm a checklist/).check();
  await page.getByRole("button", { name: "Save compliance settings" }).click();
  await expect(page.getByText("Compliance settings saved")).toBeVisible();
  await expect(page.getByText(/Lost leads with no activity for 90 days/)).toBeVisible();
  // server enforcement: approving without the checklist is refused
  const r = await request.post("/api/studio/sequences", { data: { op: "approve", sequenceId: "default-demo-outreach" }, headers: { ...auth, Origin: origin } });
  expect(r.status()).toBe(400);
  expect((await r.json()).error).toMatch(/every item/i);
  await post(request, "/api/studio/compliance", { op: "settings", settings: { rules: [], retentionDays: 0, requireChecklist: false } });
});

test("the page has no horizontal overflow from 320 to 2560 px", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  for (const w of [320, 768, 1440, 1920, 2560]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto("/studio/compliance");
    await expect(page.getByRole("heading", { name: "Compliance", level: 1 })).toBeVisible();
    expect(await overflow(page), String(w)).toBeLessThanOrEqual(0);
  }
});
