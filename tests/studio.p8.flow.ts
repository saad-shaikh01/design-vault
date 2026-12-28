import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * P8 analytics and data safety. Email and WhatsApp stay in mock mode, so "sent" messages only reach the local mock
 * outbox. Backups are written under the test STUDIO_DIR and are checked by size/header only, never printed.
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
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const settings = {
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
};
async function sentLead(request: APIRequestContext, n: number, industry: string) {
  const { id } = await post(request, "/api/studio", {
    op: "create",
    name: `P8Flow Business ${n}`,
    industry,
    city: "Leeds",
    contact: "Alex",
    email: `p8flow${n}@example.test`,
    phone: `+44 7700 9008${String(n).padStart(2, "0")}`,
  });
  await post(request, "/api/studio/leads", { op: "bulk", action: "stage", ids: [id], stage: "Contacted" });
  const m = await post(request, "/api/studio/messages", { op: "create", leadId: id, channel: "email", kind: "manual", subject: "Your website", body: "Hello from the studio" });
  await post(request, "/api/studio/messages", { op: "approve", ids: [m.id] });
  const sent = await post(request, "/api/studio/messages", { op: "send", id: m.id });
  expect(sent.result.ok, JSON.stringify(sent.result)).toBe(true);
  return id as string;
}

test.describe.configure({ mode: "serial" });
let ids: string[] = [];
test.beforeAll(async ({ playwright, baseURL }) => {
  origin = baseURL!;
  const ctx = await playwright.request.newContext({ baseURL });
  await post(ctx, "/api/studio/messaging", settings);
  ids = [await sentLead(ctx, 1, "Dental"), await sentLead(ctx, 2, "Dental"), await sentLead(ctx, 3, "Roofing")];
  await post(ctx, "/api/studio/inbox", { op: "log-reply", leadId: ids[0], channel: "email", text: "Yes, lets meet on Thursday", outcome: "meeting" });
  await post(ctx, "/api/studio/inbox", { op: "log-reply", leadId: ids[1], channel: "email", text: "Interesting, tell me more", outcome: "interested" });
  await ctx.dispose();
});

test("the new endpoints need the owner login", async ({ request }) => {
  for (const url of ["/api/studio/analytics", "/api/studio/backup", "/api/studio/suppression"])
    expect((await request.get(url)).status(), url).toBe(401);
  expect((await request.post("/api/studio/backup", { data: { op: "create" } })).status()).toBe(401);
});

test("analytics shows real funnel and rates, switches period and group, and reconciles with the send log", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/analytics");
  await expect(page.getByRole("heading", { name: "Analytics", level: 1 })).toBeVisible();
  const funnel = page.getByRole("region", { name: "Funnel" }).or(page.locator("section[aria-labelledby=an-funnel]"));
  await expect(funnel.getByRole("img", { name: /^Contacted: \d+ of \d+ leads$/ })).toBeVisible();
  await expect(funnel.getByRole("img", { name: /^Meeting: [1-9]\d* of/ })).toBeVisible();

  // the numbers are the API's numbers
  const api = await (await request.get("/api/studio/analytics?range=30", { headers: auth })).json();
  expect(api.totals.replied).toBeGreaterThanOrEqual(2);
  const rates = page.locator("section[aria-labelledby=an-rates]");
  await expect(rates.getByRole("row", { name: /Not in a sequence/ })).toBeVisible();
  await rates.getByRole("button", { name: "Industry" }).click();
  await expect(rates.getByRole("button", { name: "Industry" })).toHaveAttribute("aria-pressed", "true");
  await expect(rates.getByRole("row", { name: /^Dental/ })).toBeVisible();
  await expect(rates.getByRole("row", { name: /^Roofing/ })).toBeVisible();
  const dental = api.groups.industry.find((g: { key: string }) => g.key === "Dental");
  expect(dental.replied).toBeGreaterThanOrEqual(2);

  // keyboard: arrow-free tab buttons are reachable and toggle with Enter
  await rates.getByRole("button", { name: "Channel" }).focus();
  await page.keyboard.press("Enter");
  await expect(rates.getByRole("row", { name: /^Email/ })).toBeVisible();

  await page.getByRole("button", { name: "7 days" }).click();
  await expect(page.getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("reconciliation")).toContainText("match");
  await expect(page.getByTestId("reconciliation")).toContainText("mock provider");
  await shot(page, "p8-analytics");

  // CSV export
  const csv = await request.get("/api/studio/analytics?range=all&format=csv&part=channel", { headers: auth });
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect((await csv.text()).split("\r\n")[0]).toContain("messages_sent");
  expect((await request.get("/api/studio/analytics?format=csv&part=nope", { headers: auth })).status()).toBe(400);
});

test("analytics shows an honest empty state for a period with nothing in it", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.route("**/api/studio/analytics?range=90", async (route) => {
    const r = await route.fetch();
    const body = await r.json();
    body.totals = { ...body.totals, leads: 0, sent: 0 };
    await route.fulfill({ response: r, json: body });
  });
  await page.goto("/studio/analytics");
  await page.getByRole("button", { name: "90 days" }).click();
  await expect(page.getByText("No data in this period")).toBeVisible();
});

test("analytics has no overflow at 320, 768, 1440, 1920 and 2560 and respects reduced motion", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const w of [320, 768, 1440, 1920, 2560]) {
    await page.setViewportSize({ width: w, height: w > 1000 ? 1100 : 900 });
    for (const path of ["/studio/analytics", "/studio/settings"]) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect(await overflow(page), `${path} at ${w}`).toBeLessThanOrEqual(0);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio/analytics");
  const fill = page.locator(".an-fill").first();
  await expect(fill).toBeVisible();
  expect(await fill.evaluate((el) => getComputedStyle(el).transitionDuration)).toMatch(/^0s/);
});

test("backup now, verify, download; restore stays a command; suppression export and import with preview", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/settings");
  const backup = page.locator("section[aria-labelledby=ds-backup]");
  await expect(backup.getByRole("heading", { name: "Backup" })).toBeVisible();
  await backup.getByRole("button", { name: "Back up now" }).click();
  const row = backup.getByRole("row", { name: /studio-manual-/ }).first();
  await expect(row).toBeVisible();
  const name = (await row.locator("td").first().innerText()).trim();
  expect(name).toMatch(/^studio-manual-\d{8}T\d{6}Z-[0-9a-f]{6}\.sqlite$/);
  await row.getByRole("button", { name: `Verify ${name}` }).click();
  await expect(page.getByText("Backup is valid")).toBeVisible();

  const dl = await request.get(`/api/studio/backup?download=${name}`, { headers: auth });
  expect(dl.ok()).toBeTruthy();
  expect(dl.headers()["cache-control"]).toContain("no-store");
  expect((await dl.body()).subarray(0, 15).toString()).toBe("SQLite format 3");
  // path traversal and unknown names are refused
  for (const bad of ["../studio.sqlite", "studio.sqlite", "..%2F..%2Fetc%2Fpasswd"])
    expect((await request.get(`/api/studio/backup?download=${bad}`, { headers: auth })).status()).toBe(400);
  // no restore endpoint exists
  expect((await request.post("/api/studio/backup", { data: { op: "restore", name }, headers: { ...auth, Origin: origin } })).status()).toBe(400);
  const restore = page.locator("section[aria-labelledby=ds-restore]");
  await expect(restore).toContainText("never happens from this page");
  await expect(restore).toContainText("npm run studio:restore");
  await shot(page, "p8-settings-backup");

  // suppression import: preview first, then confirm
  const supp = page.locator("section[aria-labelledby=ds-supp]");
  const dir = mkdtempSync(join(tmpdir(), "p8-"));
  const file = join(dir, "suppress.csv");
  writeFileSync(file, "email,reason\r\nflow-stop@example.test,asked to stop\r\nnot an address,x\r\n");
  await supp.getByLabel("Choose a suppression CSV to import").setInputFiles(file);
  const preview = supp.getByRole("group", { name: "Import preview" });
  await expect(preview).toContainText("1 to add");
  await expect(preview).toContainText("1 skipped");
  await expect(preview).toContainText("Line 3");
  // nothing is stored until the owner confirms
  expect(await (await request.get("/api/studio/suppression", { headers: auth })).text()).not.toContain("flow-stop@example.test");
  await shot(page, "p8-import-preview");
  await preview.getByRole("button", { name: "Import 1 entries" }).click();
  await expect(preview).toBeHidden();
  const exported = await request.get("/api/studio/suppression", { headers: auth });
  expect(exported.headers()["content-type"]).toContain("text/csv");
  expect(await exported.text()).toContain("flow-stop@example.test,email,asked to stop");
  // the list in the messaging settings shows it too
  await page.reload();
  await expect(page.getByRole("cell", { name: "flow-stop@example.test", exact: true })).toBeVisible();

  // cancelling an import changes nothing
  writeFileSync(file, "cancel-me@example.test\r\n");
  await supp.getByLabel("Choose a suppression CSV to import").setInputFiles(file);
  await supp.getByRole("button", { name: "Cancel" }).click();
  await expect(supp.getByRole("group", { name: "Import preview" })).toBeHidden();
  expect(await (await request.get("/api/studio/suppression", { headers: auth })).text()).not.toContain("cancel-me@example.test");
  expect(readFileSync(file, "utf8")).toContain("cancel-me"); // temp file only
});
