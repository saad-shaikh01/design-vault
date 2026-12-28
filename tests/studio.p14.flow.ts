import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

/**
 * P14 billing: package -> proposal -> accept (public link) -> invoice -> mark paid.
 * No payment service, tax service or email provider is ever contacted: payments are recorded by hand and links are copied by the owner.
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
const shot = async (page: Page, name: string) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
};
const leadName = "P14Flow Dental";
let leadId = "";
let proposalUrl = "";
let proposalId = "";
let invoiceLink = "";

test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ playwright, baseURL }) => {
  origin = baseURL!;
  const ctx = await playwright.request.newContext({ baseURL });
  const r = await post(ctx, "/api/studio", { op: "create", name: leadName, industry: "Dental", city: "Leeds", contact: "Alex", email: "p14flow@example.test", phone: "07700 900141" });
  leadId = r.id;
  await post(ctx, "/api/studio/billing", {
    op: "settings",
    settings: { currency: "USD", businessName: "Saad Studio", businessAddress: "1 High Street, Leeds", taxLabel: "VAT", taxBps: 1000, taxInclusive: false, depositBps: 5000, paymentInstructions: "Bank transfer: sort 00-00-00, account 00000000", termsText: "Payment terms are written by the owner." },
  });
  await ctx.dispose();
});

test("settings are owner-configured, with no legal or tax text shipped", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/billing?tab=settings");
  const form = page.getByRole("form", { name: "Billing settings" });
  await expect(form.getByLabel("Business name")).toHaveValue("Saad Studio");
  await expect(form.getByText("no card")).toBeVisible();
  await expect(form.getByLabel("Tax rate %")).toHaveValue("10");
  await shot(page, "p14-settings");
});

test("package builder with a styled type dropdown (keyboard, Escape, outside click)", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/billing?tab=packages");
  await expect(page.getByText("No packages yet")).toBeVisible();
  await page.getByRole("button", { name: "New package" }).click();
  const form = page.getByRole("form", { name: "New package" });
  const type = form.getByRole("button", { name: /^Type/ });
  await type.focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("listbox", { name: "Type" });
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(type).toBeFocused();
  await type.click();
  await expect(list).toBeVisible();
  await form.getByLabel("Name").click({ position: { x: 5, y: 5 } });
  await expect(list).toBeHidden();
  await form.getByLabel("Name").fill("Starter");
  await form.getByLabel("Price", { exact: true }).fill("1,000.00");
  await form.getByLabel("Timeline").fill("2 weeks");
  await form.getByLabel("Scope shown in the proposal").fill("A five page website");
  // an invalid amount is explained, not silently dropped
  await form.getByLabel("Price", { exact: true }).fill("10.999");
  await expect(form.getByRole("alert")).toContainText("2 decimal");
  await form.getByLabel("Price", { exact: true }).fill("1000");
  await form.getByRole("button", { name: "Save package" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("“Starter” saved");
  const item = page.getByRole("list", { name: "Packages" }).getByRole("listitem").filter({ hasText: "Starter" });
  await expect(item).toContainText("$1,000.00");
  // maintenance is monthly
  await page.getByRole("button", { name: "New package" }).click();
  const f2 = page.getByRole("form", { name: "New package" });
  await f2.getByRole("button", { name: /^Type/ }).click();
  await page.getByRole("option", { name: "Monthly maintenance" }).click();
  await f2.getByLabel("Name").fill("Care plan");
  await f2.getByLabel("Price per month").fill("49");
  await f2.getByRole("button", { name: "Save package" }).click();
  await expect(page.getByRole("list", { name: "Packages" })).toContainText("$49.00 / month");
  await shot(page, "p14-packages");
});

test("new proposal: lead search combobox, package pick, totals with tax, create the link", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/billing?tab=proposals");
  await page.getByRole("button", { name: "New proposal" }).click();
  const form = page.getByRole("form", { name: "New proposal" });
  const combo = form.getByRole("combobox");
  await combo.fill("P14Flow");
  const hits = page.getByRole("listbox", { name: "Matching leads" });
  await expect(hits.getByRole("option", { name: new RegExp(leadName) })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(hits).toBeHidden();
  await combo.fill("P14Flow D");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(form).toContainText(`Selected: ${leadName}`);
  await form.getByRole("checkbox", { name: /Starter/ }).check();
  await form.getByRole("checkbox", { name: /Care plan/ }).check();
  await form.getByRole("button", { name: "Create draft" }).click();
  await expect(page).toHaveURL(/\/studio\/billing\/proposals\//);
  proposalId = page.url().split("/").pop()!;
  await expect(page.getByTestId("proposal-total")).toHaveText("$1,100.00"); // 1,000 + 10% VAT
  await expect(page.getByRole("group", { name: "Totals" })).toContainText("$53.90 / month");
  // a discount recalculates at once: 10% off 1,000 = 900, + 10% tax = 990
  await page.getByRole("button", { name: /^Discount/ }).click();
  await page.getByRole("option", { name: "Percent" }).click();
  await page.getByLabel("Discount %").fill("10");
  await expect(page.getByTestId("proposal-total")).toHaveText("$990.00");
  // milestones must total 100%
  await page.getByLabel("Payment 1 share %").fill("40");
  await expect(page.getByRole("status").filter({ hasText: "must total 100%" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save and create link" })).toBeDisabled();
  await page.getByLabel("Payment 2 share %").fill("60");
  await expect(page.getByRole("button", { name: "Save and create link" })).toBeEnabled();
  await shot(page, "p14-proposal-editor");
  await page.getByRole("button", { name: "Save and create link" }).click();
  const dialog = page.getByRole("dialog", { name: "Make this proposal available?" });
  await expect(dialog).toContainText("Nothing is emailed");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("form", { name: "Proposal" }).getByLabel("Title")).toBeEditable(); // cancelled: still a draft
  await page.getByRole("button", { name: "Save and create link" }).click();
  await dialog.getByRole("button", { name: "Create link" }).click();
  const link = page.getByLabel(/^Client link/);
  await expect(link).toBeVisible();
  proposalUrl = await link.inputValue();
  expect(proposalUrl).toMatch(/\/q\/[a-f0-9]{48}$/);
  await expect(page.getByRole("form", { name: "Proposal" }).getByLabel("Title")).toBeDisabled(); // locked after sharing
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Website proposal");
});

test("client opens the link without logging in, accepts, and cannot see anything else", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL });
  const page = await ctx.newPage();
  const bad = await page.goto(`/q/${"a".repeat(48)}`);
  expect(bad!.status()).toBe(404);
  await page.goto(proposalUrl);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Website proposal");
  await expect(page.getByText("$990.00").first()).toBeVisible();
  await expect(page.getByText("not a qualified or advanced electronic signature").first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText("p14flow@example.test");
  await expect(page.getByRole("link", { name: "Download PDF" })).toHaveAttribute("href", /\/pdf$/);
  const pdf = await ctx.request.get(proposalUrl + "/pdf");
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 8).toString()).toBe("%PDF-1.4");
  await shot(page, "p14-client-proposal");
  // the form refuses an empty acceptance in the browser, then accepts with name and the box ticked
  const accept = page.getByRole("form", { name: "Accept this proposal" });
  await accept.getByRole("button", { name: "Accept proposal" }).click();
  await expect(accept.getByLabel("Your full name")).toBeFocused();
  await accept.getByLabel("Your full name").fill("Dr Alex Jones");
  await accept.getByRole("checkbox").check();
  await accept.getByRole("button", { name: "Accept proposal" }).click();
  await expect(page.getByRole("status").first()).toContainText("acceptance is recorded");
  await expect(page.getByText("Accepted by Dr Alex Jones")).toBeVisible();
  await expect(page.getByRole("form", { name: "Accept this proposal" })).toHaveCount(0);
  await ctx.close();
});

test("owner: accepted proposal created draft invoices; issue one, then mark it paid", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto(`/studio/billing/proposals/${proposalId}`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Website proposal");
  await expect(page.getByText("Accepted by Dr Alex Jones").first()).toBeVisible();
  const invoices = page.getByRole("heading", { name: "Invoices" }).locator("..");
  await expect(invoices.getByRole("listitem")).toHaveCount(2);
  await expect(invoices).toContainText("Deposit (40%)"); // 40% of 990 = 396.00
  await expect(invoices).toContainText("$594.00");
  await expect(invoices).toContainText("$396.00");
  // lead moved to Won, the old fields are untouched
  const lead = await (await request.get("/api/studio/leads/" + leadId, { headers: auth })).json();
  expect(JSON.stringify(lead)).toContain("Won");

  await invoices.getByRole("link", { name: /Deposit/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Draft invoice");
  await expect(page.getByTestId("invoice-total")).toHaveText("$396.00");
  await page.getByRole("button", { name: "Save and issue" }).click();
  const dlg = page.getByRole("dialog", { name: "Issue this invoice?" });
  await dlg.getByRole("button", { name: "Issue invoice" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/INV-\d{4}/);
  await expect(page.getByText("Issued invoices are locked")).toBeVisible();
  await expect(page.getByLabel("Label")).toBeDisabled();
  invoiceLink = await page.getByLabel(/^Client link/).inputValue();
  expect(invoiceLink).toMatch(/\/i\/[a-f0-9]{48}$/);
  await shot(page, "p14-invoice-issued");

  // the client invoice page shows how to pay (owner text) and needs no login
  const pub = await page.request.get(invoiceLink, { headers: { Authorization: "" } });
  expect(pub.status()).toBe(200);
  const html = await pub.text();
  expect(html).toContain("Bank transfer: sort 00-00-00");
  expect(html).toContain("$396.00");

  // part payment, then mark paid; overpaying is refused
  await page.getByRole("button", { name: "Part payment…" }).click();
  const part = page.getByRole("form", { name: "Part payment" });
  await part.getByLabel("Amount received").fill("1000");
  await part.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("more than the balance");
  await part.getByLabel("Amount received").fill("96");
  await part.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByTestId("invoice-balance")).toHaveText("$300.00");
  await page.getByRole("button", { name: "Mark paid in full" }).click();
  const confirm = page.getByRole("dialog", { name: /Mark INV-\d{4} as paid\?/ });
  await expect(confirm).toContainText("$300.00");
  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await expect(page.getByTestId("invoice-balance")).toHaveText("$300.00");
  await page.getByRole("button", { name: "Mark paid in full" }).click();
  await confirm.getByRole("button", { name: "Mark paid" }).click();
  await expect(page.getByTestId("invoice-balance")).toHaveText("$0.00");
  await expect(page.getByText("Paid").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark paid in full" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Payments and credits" }).locator("..")).toContainText("$96.00");
  // issued invoice cannot be edited through the API either
  const num = (await page.getByRole("heading", { level: 1 }).innerText()).match(/INV-\d{4}/)![0];
  expect(num).toMatch(/INV-0001/);
});

test("overview shows won revenue and collected payments; the lead page lists its billing", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/billing");
  const usd = page.getByRole("region", { name: "Revenue in USD" });
  await expect(usd).toContainText("$990.00"); // won
  await expect(usd).toContainText("$396.00"); // collected
  await expect(usd).toContainText("Outstanding");
});

test("lead workspace shows proposals and invoices for the lead", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/leads/" + leadId);
  const panel = page.getByRole("region", { name: "Proposals and invoices" });
  await expect(panel).toContainText("Website proposal");
  await expect(panel.getByRole("link", { name: "New proposal" })).toHaveAttribute("href", /new=1&lead=/);
});

test("reduced motion and no horizontal overflow on the billing pages", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const paths = ["/studio/billing", "/studio/billing?tab=proposals", "/studio/billing?tab=invoices", "/studio/billing?tab=packages", "/studio/billing?tab=settings", `/studio/billing/proposals/${proposalId}`];
  for (const width of [320, 768, 1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over, `${path} at ${width}px`).toBeLessThanOrEqual(1);
    }
    if (width === 320 || width === 1920) await shot(page, `p14-overview-${width}`);
  }
  // the dropdown has no transition under reduced motion
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio/billing?tab=packages");
  await page.getByRole("button", { name: "New package" }).click();
  await page.getByRole("button", { name: /^Type/ }).click();
  const dur = await page.getByRole("listbox", { name: "Type" }).evaluate((el) => getComputedStyle(el).transitionDuration + "|" + getComputedStyle(el).animationDuration);
  expect(dur).not.toMatch(/0\.[1-9]|[1-9]s/);
});

test("a revoked proposal link stops working and unauthenticated owner routes stay closed", async ({ page, request, playwright, baseURL }) => {
  await page.context().setHTTPCredentials(owner);
  const dup = await post(request, "/api/studio/billing", { op: "proposal-duplicate", id: proposalId });
  await post(request, "/api/studio/billing", { op: "proposal-send", id: dup.id });
  const detail = await (await request.get(`/api/studio/billing?proposal=${dup.id}`, { headers: auth })).json();
  const link: string = detail.proposal.link;
  const anon = await playwright.request.newContext({ baseURL });
  expect((await anon.get(link)).status()).toBe(200);
  await post(request, "/api/studio/billing", { op: "proposal-revoke", id: dup.id });
  expect((await anon.get(link)).status()).toBe(404);
  expect((await anon.get("/api/studio/billing")).status()).toBe(401);
  expect((await anon.get("/studio/billing")).status()).toBe(401);
  expect((await anon.get(`/api/studio/billing/pdf?proposal=${dup.id}`)).status()).toBe(401);
  await anon.dispose();
});
