import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

/**
 * P15 delivery and client portal: won lead -> project -> portal link -> client uploads -> unpaid delivery is blocked ->
 * invoice paid -> deliver -> client downloads -> revoke. Nothing is emailed and no storage or payment service is contacted:
 * files live in the local test directory and payments are recorded by hand.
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
const shot = async (page: Page, name: string, full = true) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: full });
};
const leadName = "P15Flow Bakery";
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("logo-bytes")]);
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("final-site-contents")]);
let leadId = "";
let projectId = "";
let invoiceId = "";
let portalUrl = "";

test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ playwright, baseURL }) => {
  origin = baseURL!;
  const ctx = await playwright.request.newContext({ baseURL });
  const r = await post(ctx, "/api/studio", { op: "create", name: leadName, industry: "Bakery", city: "Leeds", contact: "Alex", email: "p15flow@example.test", phone: "07700 900151" });
  leadId = r.id;
  await post(ctx, "/api/studio/billing", { op: "settings", settings: { currency: "USD", businessName: "Saad Studio", businessAddress: "1 High Street, Leeds", taxBps: 0, depositBps: 5000, paymentInstructions: "Bank transfer: 00-00-00" } });
  await post(ctx, "/api/studio/leads", { op: "move", moves: [{ id: leadId, stage: "Won" }] });
  const inv = await post(ctx, "/api/studio/billing", { op: "invoice-create", leadId, label: "Website build", lines: [{ kind: "custom", description: "Website build", qty: 1, unit_minor: 120000, interval: "" }] });
  invoiceId = inv.id;
  await post(ctx, "/api/studio/billing", { op: "invoice-issue", id: invoiceId });
  await ctx.dispose();
});

test("a won lead is offered as ready to start and becomes a project", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/projects");
  const ready = page.getByRole("region", { name: "Won, ready to start" });
  await expect(ready).toContainText(leadName);
  await shot(page, "p15-projects-ready");
  await ready.getByRole("button", { name: "Start project" }).first().click();
  await expect(page).toHaveURL(/\/studio\/projects\/[a-f0-9]{24}/);
  projectId = page.url().split("/").pop()!.split("?")[0];
  await expect(page.getByRole("heading", { level: 1 })).toContainText(leadName);
});

test("overview: stage dropdown is styled and keyboard operable; preview link and brief save", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/projects/${projectId}`);
  const details = page.getByRole("form", { name: "Project details" });
  const stage = details.getByRole("button", { name: /^Stage/ });
  await stage.focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("listbox", { name: "Stage" });
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(stage).toBeFocused();
  await stage.click();
  await expect(list).toBeVisible();
  await details.getByLabel("Project name").click({ position: { x: 5, y: 5 } });
  await expect(list).toBeHidden();
  await stage.click();
  await page.getByRole("option", { name: "In progress" }).click();
  await details.getByLabel("Preview link shown to the client").fill("https://preview.example.test/bakery");
  await details.getByLabel("Revision rounds included").fill("1");
  await details.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Saved");
  // a bad preview link is refused with a message, not stored
  await details.getByLabel("Preview link shown to the client").fill("javascript:alert(1)");
  await details.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText(/https/i);
  await details.getByLabel("Preview link shown to the client").fill("https://preview.example.test/bakery");
  await details.getByRole("button", { name: "Save details" }).click();
  await shot(page, "p15-overview");
});

test("handover checklist refuses credentials and keeps only a status", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/projects/${projectId}?tab=checklists`);
  const handover = page.getByRole("region", { name: "Handover checklist" });
  const note = handover.getByLabel("Note for Credentials handed over");
  await note.fill("password: hunter2");
  await note.blur();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("looks like a password");
  await handover.locator("li", { hasText: "Credentials handed over" }).getByRole("button", { name: "Mark handed over" }).click();
  await expect(handover.locator("li", { hasText: "Credentials handed over" })).toContainText("Provided");
  await expect(page.locator("body")).not.toContainText("hunter2");
  await shot(page, "p15-checklists");
});

test("milestones, an approval request and a portal link are created", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/projects/${projectId}?tab=plan`);
  const ms = page.getByRole("region", { name: "Milestones" });
  await ms.getByRole("checkbox", { name: "Brief and materials received" }).click();
  await expect(ms.getByRole("checkbox", { name: "Brief and materials received" })).toBeChecked();
  const approvals = page.getByRole("region", { name: "Approvals" });
  await approvals.getByLabel("What needs approval").fill("Home page design");
  await approvals.getByRole("button", { name: "Request approval" }).click();
  await expect(approvals).toContainText("Home page design");
  await page.goto(`/studio/projects/${projectId}?tab=portal`);
  const links = page.getByRole("region", { name: "Portal links" });
  await links.getByLabel("Label (who it is for)").fill("Alex");
  await links.getByRole("button", { name: "Create link" }).click();
  const fresh = links.getByLabel(/^New link/);
  await expect(fresh).toBeVisible();
  portalUrl = await fresh.inputValue();
  expect(portalUrl).toMatch(/\/portal\/[a-f0-9]{48}$/);
  // the owner list never shows the secret again
  await page.reload();
  await expect(page.getByRole("region", { name: "Portal links" })).toContainText("Alex");
  await expect(page.locator("body")).not.toContainText(portalUrl.split("/").pop()!);
});

test("client portal: no login, private headers, uploads, bad files refused, revision cap, approval, message", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL });
  const page = await ctx.newPage();
  const bad = await page.goto(`/portal/${"b".repeat(48)}`);
  expect(bad!.status()).toBe(404);
  const res = await page.goto(portalUrl);
  expect(res!.status()).toBe(200);
  expect(res!.headers()["x-robots-tag"]).toMatch(/noindex/);
  expect(res!.headers()["cache-control"]).toMatch(/no-store/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(leadName);
  await expect(page.locator("body")).not.toContainText("p15flow@example.test");
  await expect(page.getByRole("progressbar", { name: "Project progress" })).toHaveAttribute("aria-valuenow", "25");
  await expect(page.getByRole("link", { name: "Open your preview" })).toHaveAttribute("href", "https://preview.example.test/bakery");
  // keyboard: the first Tab stop is the skip link, and it moves focus into the page
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  // upload a logo to its item
  const logo = page.getByRole("form", { name: "Upload for Logo" });
  await logo.getByLabel(/Choose a file for/).setInputFiles({ name: "../../logo.png", mimeType: "text/html", buffer: PNG });
  await logo.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByRole("status")).toContainText("File received");
  await expect(page.getByRole("link", { name: "logo.png" })).toBeVisible();
  // an executable is refused with a reason
  const other = page.getByRole("form", { name: "Upload another file" });
  await other.getByLabel("Another file").setInputFiles({ name: "setup.exe", mimeType: "application/x-msdownload", buffer: Buffer.from("MZ\0\0") });
  await other.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByRole("alert")).toContainText("not accepted");
  // a PNG that is really text is refused
  await page.getByRole("form", { name: "Upload another file" }).getByLabel("Another file").setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("just text") });
  await page.getByRole("form", { name: "Upload another file" }).getByRole("button", { name: "Upload" }).click();
  await expect(page.getByRole("alert")).toContainText("do not match");
  // revisions: one round, then the cap explains itself
  await page.goto(portalUrl);
  const rev = page.getByRole("form", { name: "Request a revision" });
  await rev.getByLabel("What should change?").fill("Make the logo bigger");
  await rev.getByRole("button", { name: "Send revision request" }).click();
  await expect(page.getByRole("status")).toContainText("Revision request sent");
  await expect(page.getByText("1 used, 0 left")).toBeVisible();
  await expect(page.getByRole("form", { name: "Request a revision" })).toHaveCount(0);
  await expect(page.getByText("All revision rounds are used")).toBeVisible();
  // approval
  const approve = page.getByRole("form", { name: "Answer: Home page design" });
  await approve.getByLabel("Your name").fill("Alex Baker");
  await approve.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("status")).toContainText("Approved");
  // message
  const msg = page.getByRole("form", { name: "Send a message" });
  await msg.getByLabel("Your message").fill("Please extend my deadline to Friday");
  await msg.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("log", { name: "Message history" })).toContainText("deadline to Friday");
  // before payment: no final files, only a note
  await expect(page.getByText("Your final files will appear here after delivery.")).toBeVisible();
  await expect(page.getByText("Delivery follows payment")).toBeVisible();
  await expect(page.getByRole("link", { name: /Open invoice/ })).toBeVisible();
  await shot(page, "p15-portal-before-delivery");
  await ctx.close();
});

test("owner: final file is held and delivery is blocked while the invoice is unpaid", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/projects/${projectId}?tab=files`);
  const final = page.getByRole("region", { name: "Final files", exact: true });
  await final.getByLabel("Add a final file").setInputFiles({ name: "site.zip", mimeType: "application/zip", buffer: ZIP });
  await expect(final).toContainText("site.zip");
  await expect(final).toContainText("Held");
  const mine = page.getByRole("region", { name: "Files from the client" });
  await expect(mine).toContainText("logo.png");
  await page.goto(`/studio/projects/${projectId}?tab=delivery`);
  const gate = page.getByRole("status").filter({ hasText: "Delivery is blocked" });
  await expect(gate).toContainText("not paid in full");
  await expect(page.getByRole("button", { name: "Deliver project" })).toBeDisabled();
  await shot(page, "p15-delivery-blocked");
  // the API refuses too
  const r = await page.request.post("/api/studio/portal", { data: { op: "deliver", projectId }, headers: { ...auth, Origin: origin } });
  expect(r.status()).toBe(400);
  expect(await r.text()).toMatch(/blocked/i);
});

test("revision and message are visible to the owner", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/projects/${projectId}?tab=revisions`);
  await expect(page.getByText("1 of 1 used")).toBeVisible();
  await expect(page.getByText("Make the logo bigger")).toBeVisible();
  const status = page.getByRole("button", { name: /^Status of revision 1/ });
  await status.click();
  await page.getByRole("option", { name: "Done" }).click();
  await expect(status).toContainText("Done");
  await page.goto(`/studio/projects/${projectId}?tab=portal`);
  await expect(page.getByRole("log", { name: "Message history" })).toContainText("deadline to Friday");
  await page.getByRole("form", { name: "Reply" }).getByLabel("Reply in the portal").fill("Friday is fine, thank you");
  await page.getByRole("form", { name: "Reply" }).getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByRole("log", { name: "Message history" })).toContainText("Friday is fine");
});

test("invoice paid -> deliver (Escape cancels first, then confirm)", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await post(request, "/api/studio/billing", { op: "invoice-mark-paid", id: invoiceId });
  await page.goto(`/studio/projects/${projectId}?tab=delivery`);
  await expect(page.getByRole("status").filter({ hasText: "every project invoice is settled" })).toBeVisible();
  const deliver = page.getByRole("button", { name: "Deliver project" });
  await expect(deliver).toBeEnabled();
  await deliver.click();
  const dialog = page.getByRole("dialog", { name: "Deliver this project?" });
  await expect(dialog).toContainText("1 final file");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(deliver).toBeFocused();
  await deliver.click();
  await dialog.getByRole("button", { name: "Deliver now" }).click();
  await expect(page.getByRole("button", { name: "Withdraw delivery" })).toBeVisible();
  const lead = await (await request.get("/api/studio/leads/" + leadId, { headers: auth })).json();
  expect(JSON.stringify(lead)).toContain("Delivered");
  await shot(page, "p15-delivered");
});

test("client downloads the final file; testimonial and referral work; the owner turns the referral into a lead", async ({ browser, baseURL, page: ownerPage }) => {
  const ctx = await browser.newContext({ baseURL, acceptDownloads: true });
  const page = await ctx.newPage();
  await page.goto(portalUrl);
  await expect(page.getByRole("heading", { name: "Your final files" })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "site.zip" }).click()]);
  expect(download.suggestedFilename()).toBe("site.zip");
  const { readFile } = await import("node:fs/promises");
  const path = await download.path();
  expect((await readFile(path!)).equals(ZIP)).toBe(true);
  // direct request: attachment, nosniff, sandbox
  const href = await page.getByRole("link", { name: "site.zip" }).getAttribute("href");
  const raw = await ctx.request.get(href!);
  expect(raw.headers()["content-disposition"]).toMatch(/^attachment/);
  expect(raw.headers()["x-content-type-options"]).toBe("nosniff");
  expect(raw.headers()["content-security-policy"]).toContain("sandbox");
  const t = page.getByRole("form", { name: "Leave a testimonial" });
  await t.getByLabel("Your testimonial").fill("Fast, friendly and the site looks great.");
  await t.getByLabel("Your name").fill("Alex Baker");
  await t.getByRole("checkbox").check();
  await t.getByRole("button", { name: "Send testimonial" }).click();
  await expect(page.getByRole("status")).toContainText("Thank you for your testimonial");
  const ref = page.getByRole("form", { name: "Refer someone" });
  await ref.getByLabel("Their name").fill("Pat Cook");
  await ref.getByLabel("Business").fill("Pat's Pies");
  await ref.getByLabel("Email or phone").fill("pat@pies.example.test");
  await ref.getByRole("button", { name: "Send introduction" }).click();
  await expect(page.getByRole("status")).toContainText("We will reach out");
  await shot(page, "p15-portal-delivered");
  await ctx.close();
  await ownerPage.context().setHTTPCredentials(owner);
  await ownerPage.goto(`/studio/projects/${projectId}?tab=delivery`);
  await expect(ownerPage.getByText("Fast, friendly and the site looks great.")).toBeVisible();
  await ownerPage.getByRole("button", { name: "Add as lead" }).click();
  await expect(ownerPage.getByRole("link", { name: "Open the new lead" })).toBeVisible();
  const leads = await (await ownerPage.request.get("/api/studio/leads?q=Pat%27s%20Pies", { headers: auth })).text();
  expect(leads).toContain("Referral");
});

test("owner revokes the link: pages and downloads stop at once", async ({ page, browser, baseURL }) => {
  const anon = await browser.newContext({ baseURL });
  const client = await anon.newPage();
  expect((await client.goto(portalUrl))!.status()).toBe(200);
  const href = await client.getByRole("link", { name: "site.zip" }).getAttribute("href");
  expect((await anon.request.get(href!)).status()).toBe(200);
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/projects/${projectId}?tab=portal`);
  await page.getByRole("button", { name: "Revoke" }).click();
  const dialog = page.getByRole("dialog", { name: "Revoke this link?" });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Revoke" }).click();
  await dialog.getByRole("button", { name: "Revoke link" }).click();
  await expect(page.getByRole("region", { name: "Portal links" })).toContainText("Revoked");
  expect((await client.goto(portalUrl))!.status()).toBe(404);
  expect((await anon.request.get(href!)).status()).toBe(404);
  expect((await anon.request.post(portalUrl, { data: "intent=message&body=x", headers: { "content-type": "application/x-www-form-urlencoded", origin } })).status()).toBe(404);
  await anon.close();
});

test("owner routes stay closed to the anonymous portal visitor", async ({ playwright, baseURL }) => {
  const anon = await playwright.request.newContext({ baseURL });
  expect((await anon.get("/api/studio/portal")).status()).toBe(401);
  expect((await anon.get("/studio/projects")).status()).toBe(401);
  expect((await anon.get(`/api/studio/portal/file?project=${projectId}&file=${"a".repeat(24)}`)).status()).toBe(401);
  await anon.dispose();
});

test("lead workspace panel, reduced motion, and no horizontal overflow", async ({ page, browser, baseURL }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/leads/${leadId}`);
  await expect(page.getByRole("region", { name: "Delivery" })).toContainText("P15Flow");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const paths = ["/studio/projects", "/studio/projects?tab=settings", ...["overview", "checklists", "plan", "revisions", "files", "portal", "delivery"].map((t) => `/studio/projects/${projectId}?tab=${t}`)];
  for (const width of [320, 768, 1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over, `${path} at ${width}px`).toBeLessThanOrEqual(1);
    }
    if (width === 390 || width === 1920) await shot(page, `p15-delivery-${width}`);
  }
  // the public portal: a fresh link, three widths, reduced motion has no transitions
  const link = await post(page.request, "/api/studio/portal", { op: "link-create", projectId, label: "Layout check" });
  await post(page.request, "/api/studio/portal", { op: "project-save", projectId, project: {} }).catch(() => {});
  const ctx = await browser.newContext({ baseURL, reducedMotion: "reduce" });
  const c = await ctx.newPage();
  // project is closed? no: delivered, links still work
  for (const width of [390, 1440, 1920, 2560]) {
    await c.setViewportSize({ width, height: 900 });
    await c.goto(link.link);
    await expect(c.getByRole("heading", { level: 1 })).toBeVisible();
    const over = await c.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over, `portal at ${width}px`).toBeLessThanOrEqual(1);
    await shot(c, `p15-portal-${width}`);
  }
  const dur = await c.getByRole("progressbar").locator("i").evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(dur).toMatch(/^0s/);
  await ctx.close();
});
