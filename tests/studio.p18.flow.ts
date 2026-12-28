import { test, expect, type Browser, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { createHmac } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/**
 * P18 platform, integrations and team against the built server. Everything stays local: the webhook target is a
 * loopback HTTP sink started here, the off-site backup goes to a temporary folder, and no real service is contacted.
 */
const password = process.env.STUDIO_TEST_PASSWORD!;
const shots = process.env.STUDIO_SHOTS;
const run = Date.now().toString(36);
const owner = (browser: Browser) => browser.newContext({ httpCredentials: { username: "owner", password } });
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** Names the widest offenders so a failing width check says what overflowed. */
const culprits = (page: Page) =>
  page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    return [...document.querySelectorAll("main *")]
      .filter((el) => el.getBoundingClientRect().right > vw + 1 && el.getBoundingClientRect().width > 0)
      .slice(0, 6)
      .map((el) => `${el.tagName}.${String(el.className).slice(0, 30)} right=${Math.round(el.getBoundingClientRect().right)}`);
  });
const shot = async (page: Page, name: string) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
};

async function pick(page: Page, trigger: RegExp, option: string) {
  await page.getByRole("button", { name: trigger }).click();
  await page.getByRole("option", { name: option }).click();
}
/** Creates an invitation in the owner's browser and returns the one-time link shown on screen. */
async function invite(page: Page, email: string, role: "Sales" | "Viewer") {
  await page.goto("/studio/team");
  await page.getByLabel("Email", { exact: true }).fill(email);
  if (role === "Viewer") await pick(page, /^Role:/, "Viewer");
  await page.getByRole("button", { name: "Create invitation" }).click();
  const link = page.locator(".pl-secret code");
  await expect(link).toContainText("/studio/invite/");
  const text = (await link.textContent())!;
  await page.getByRole("button", { name: "I have copied it" }).click();
  return text;
}
async function accept(browser: Browser, link: string, name: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(link);
  await expect(page.getByText(/You were invited as/)).toBeVisible();
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Password", { exact: true }).fill("a-long-password-1");
  await page.getByLabel("Repeat password").fill("a-long-password-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/studio\/today/);
  return { ctx, page };
}

test("owner invites a sales teammate; the link works once, roles are enforced and the audit log records it", async ({ browser }) => {
  const octx = await owner(browser);
  const opage = await octx.newPage();
  const link = await invite(opage, `sales-${run}@team.test`, "Sales");
  await shot(opage, "p18-team-owner");

  const { ctx, page } = await accept(browser, link, "Sam Sales");
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect(page.locator(".pl-who")).toContainText("Sales");
  // navigation shows no owner-only entries
  const nav = page.getByRole("navigation", { name: "Studio" });
  await expect(nav.getByRole("link", { name: "Team and audit" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Leads", exact: true })).toBeVisible();
  // owner-only pages and APIs answer 403 for this session
  const blocked = await page.goto("/studio/team");
  expect(blocked?.status()).toBe(403);
  const csrf = (await ctx.cookies()).find((c) => c.name === "studio_csrf")!.value;
  const origin = new URL(page.url()).origin;
  expect((await ctx.request.get("/api/studio/team")).status()).toBe(403);
  expect((await ctx.request.post("/api/studio/team", { data: { op: "invite", email: "x@y.test", role: "sales" }, headers: { Origin: origin, "x-csrf-token": csrf } })).status()).toBe(403);
  expect((await ctx.request.get("/api/studio/integrations")).status()).toBe(403);
  expect((await ctx.request.get("/api/studio/backup")).status()).toBe(403);
  // a state-changing call without the CSRF header is refused even with a valid cookie and Origin
  expect((await ctx.request.post("/api/studio/me", { data: { prefs: { theme: "dark" } }, headers: { Origin: origin } })).status()).toBe(403);
  expect((await ctx.request.post("/api/studio/me", { data: { prefs: { density: "compact" } }, headers: { Origin: origin, "x-csrf-token": csrf } })).status()).toBe(200);
  // allowed work still works: the leads list loads for sales
  await page.goto("/studio/leads");
  await expect(page.getByRole("heading", { name: "Leads" })).toBeVisible();
  // the paid lead search cannot be run by sales
  const paid = await ctx.request.post("/api/studio", { data: { op: "apifyRun", confirmed: true }, headers: { Origin: origin, "x-csrf-token": csrf } });
  expect(paid.status()).toBe(403);

  // the link is single use
  const again = await browser.newContext();
  const p2 = await again.newPage();
  await p2.goto(link);
  await expect(p2.getByText("This invitation link is not valid or has expired.")).toBeVisible();
  await again.close();

  // sign out, wrong password then the right one
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/studio\/login/);
  await page.getByLabel("Email").fill(`sales-${run}@team.test`);
  await page.getByLabel("Password").fill("wrong-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator(".pl-err")).toContainText("not correct");
  await page.getByLabel("Password").fill("a-long-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/studio\/today/);
  await ctx.close();

  // the owner sees the person and the audit trail
  await opage.goto("/studio/team");
  await expect(opage.getByRole("cell", { name: new RegExp(`sales-${run}@team.test`) }).first()).toBeVisible();
  const audit = opage.locator("#aud-h").locator("xpath=ancestor::section");
  await expect(audit.getByRole("cell", { name: "invitation.accept" })).toBeVisible();
  await expect(audit.getByRole("cell", { name: "login", exact: true }).first()).toBeVisible();
  // disable: the person is signed out at once
  opage.once("dialog", () => {});
  await opage.getByRole("button", { name: "Disable" }).first().click();
  await opage.getByRole("button", { name: "Disable", exact: true }).last().click();
  await expect(opage.getByText("Disabled").first()).toBeVisible();
  await octx.close();
});

test("viewer is read-only: banner, no write access, role dropdown is styled and keyboard operable", async ({ browser }) => {
  const octx = await owner(browser);
  const opage = await octx.newPage();
  await opage.goto("/studio/team");
  // the open dropdown is the styled listbox, not an OS menu; Escape closes and returns focus to the trigger
  const trigger = opage.getByRole("button", { name: /^Role:/ });
  await trigger.click();
  await expect(opage.getByRole("listbox", { name: "Role" })).toBeVisible();
  await opage.keyboard.press("ArrowDown");
  await opage.keyboard.press("Escape");
  await expect(opage.getByRole("listbox", { name: "Role" })).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await opage.mouse.click(5, 300); // outside click dismisses
  await expect(opage.getByRole("listbox", { name: "Role" })).toHaveCount(0);
  const link = await invite(opage, `viewer-${run}@team.test`, "Viewer");
  const { ctx, page } = await accept(browser, link, "Vera Viewer");
  await expect(page.locator(".pl-viewer")).toContainText("View only");
  await expect(page.locator(".pl-who")).toContainText("Viewer");
  const origin = new URL(page.url()).origin;
  const csrf = (await ctx.cookies()).find((c) => c.name === "studio_csrf")!.value;
  const write = await ctx.request.post("/api/studio/leads", { data: { op: "bulk", action: "tag", ids: [], tag: "x" }, headers: { Origin: origin, "x-csrf-token": csrf } });
  expect(write.status()).toBe(403);
  expect((await ctx.request.get("/api/studio/dashboard")).status()).toBe(200);
  expect((await ctx.request.get("/api/studio/leads?format=csv")).status()).toBe(403);
  await shot(page, "p18-viewer");
  await ctx.close();
  await octx.close();
});

test("API key and signed webhook: shown once, scoped, delivered to a local sink, revocable", async ({ browser, request, baseURL }) => {
  const received: { headers: Record<string, string | string[] | undefined>; body: string }[] = [];
  const sink: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push({ headers: req.headers, body });
      res.statusCode = 200;
      res.end("ok");
    });
  });
  await new Promise<void>((r) => sink.listen(0, "127.0.0.1", r));
  const port = (sink.address() as { port: number }).port;
  const octx = await owner(browser);
  const page = await octx.newPage();
  try {
    await page.goto("/studio/integrations");
    // API key
    await page.getByRole("textbox", { name: "Name" }).fill("n8n sync");
    await page.getByRole("button", { name: "Create key" }).click();
    const secret = page.locator(".pl-secret code");
    await expect(secret).toContainText("dvk_");
    const key = (await secret.textContent())!;
    await page.getByRole("button", { name: "I have stored it" }).click();
    await expect(page.locator(".pl-secret")).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(key)).toHaveCount(0); // never shown again
    expect((await request.get("/api/v1/leads?limit=1", { headers: { Authorization: "Bearer " + key } })).status()).toBe(200);
    expect((await request.get("/api/v1/messages", { headers: { Authorization: "Bearer " + key } })).status()).toBe(403); // scope
    expect((await request.get("/api/v1/leads")).status()).toBe(401);
    const post = await request.post("/api/v1/leads", { headers: { Authorization: "Bearer " + key }, data: {} });
    expect([404, 405]).toContain(post.status());
    await page.getByRole("button", { name: "Revoke" }).first().click();
    await page.getByRole("button", { name: "Revoke key" }).click();
    await expect(page.getByText("revoked").first()).toBeVisible();
    expect((await request.get("/api/v1/leads?limit=1", { headers: { Authorization: "Bearer " + key } })).status()).toBe(401);

    // webhook
    await page.getByLabel("Destination URL (https)").fill(`http://127.0.0.1:${port}/hook`);
    await page.getByRole("button", { name: "Add webhook" }).click();
    const whsec = page.locator(".pl-secret code");
    await expect(whsec).toContainText("whsec_");
    const signing = (await whsec.textContent())!;
    await page.getByRole("button", { name: "I have stored it" }).click();
    await page.getByRole("button", { name: "Send test" }).first().click();
    await expect.poll(() => received.length, { timeout: 10_000 }).toBeGreaterThan(0);
    const hit = received[0];
    expect(hit.headers["x-studio-event"]).toBe("test");
    const sig = String(hit.headers["x-studio-signature"]);
    const t = /t=(\d+)/.exec(sig)![1];
    const expected = createHmac("sha256", signing).update(`${t}.${hit.body}`).digest("hex");
    expect(sig).toContain("v1=" + expected);
    await expect(page.getByRole("cell", { name: /test/ }).first()).toBeVisible();
    await shot(page, "p18-integrations");
    expect(baseURL).toBeTruthy();
  } finally {
    await octx.close();
    sink.close();
  }
});

test("off-site backup runs to a local folder and passes the restore test", async ({ browser }) => {
  const dir = resolve(mkdtempSync(join(tmpdir(), "studio-offsite-")));
  mkdirSync(dir, { recursive: true });
  const octx = await owner(browser);
  const page = await octx.newPage();
  await page.goto("/studio/integrations");
  await pick(page, /^Backup destination/, "Folder on this server");
  await page.getByLabel("Absolute folder path").fill(dir);
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Off-site backup settings saved").first()).toBeVisible();
  await page.getByRole("button", { name: "Back up and test restore now" }).click();
  const row = page.locator("#off-h").locator("xpath=ancestor::section").locator("tbody tr").first();
  await expect(row).toContainText("ok", { timeout: 30_000 });
  await expect(row).toContainText(/leads, schema \d+/);
  await octx.close();
});

test("keyboard shortcuts, command palette, theme and density persist; reduced motion keeps everything working", async ({ browser }) => {
  const octx = await owner(browser);
  const page = await octx.newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/studio");
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect(page.locator(".pl-who")).toBeVisible(); // the app has hydrated and loaded the signed-in person
  // g then l goes to leads; / focuses search
  await page.keyboard.press("g");
  await page.keyboard.press("l");
  await expect(page).toHaveURL(/\/studio\/leads/);
  await expect(page.getByRole("heading", { name: "Leads" })).toBeVisible();
  await page.keyboard.press("/");
  await expect(page.locator('main input[type="search"]')).toBeFocused();
  // shortcuts do not fire while typing
  await page.keyboard.type("gl?");
  await expect(page.locator('main input[type="search"]')).toHaveValue("gl?");
  await page.keyboard.press("Escape");
  await page.locator("main h1").click();
  // help dialog
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // command palette: open, filter, arrow, Enter
  await page.keyboard.press("Control+k");
  const box = page.getByRole("combobox", { name: "Type a command or search leads" });
  await expect(box).toBeFocused();
  await box.fill("analytics");
  await expect(page.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/studio\/analytics/);
  // Escape closes, outside click closes
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("listbox", { name: "Commands" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox", { name: "Commands" })).toHaveCount(0);
  await page.keyboard.press("Control+k");
  // wait until the palette is open before clicking outside it: an earlier click can land before its listener is attached
  await expect(page.getByRole("listbox", { name: "Commands" })).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(page.getByRole("listbox", { name: "Commands" })).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").fill("acme dental");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/studio\/leads\?q=acme%20dental/);

  // theme: dark applies to the whole page and survives a reload (saved on the server for this person)
  const html = page.locator("html");
  await expect(html).not.toHaveCSS("filter", /invert/);
  await page.getByRole("group", { name: "Theme" }).getByRole("button", { name: "Dark" }).click();
  await expect(html).toHaveCSS("filter", /invert/);
  await shot(page, "p18-dark");
  await page.reload();
  await expect(html).toHaveCSS("filter", /invert/);
  await page.getByRole("group", { name: "Table density" }).getByRole("button", { name: "Compact" }).click();
  await expect(page.locator(".studio")).toHaveAttribute("data-density", "compact");
  await page.reload();
  await expect(page.locator(".studio")).toHaveAttribute("data-density", "compact");
  await page.getByRole("group", { name: "Theme" }).getByRole("button", { name: "Light" }).click();
  await expect(html).not.toHaveCSS("filter", /invert/);
  await octx.close();
});

test("installable app and the phone queue", async ({ browser, request }) => {
  const manifest = await request.get("/studio.webmanifest");
  expect(manifest.status()).toBe(200);
  const m = await manifest.json();
  expect(m).toMatchObject({ display: "standalone", start_url: "/studio/today", scope: "/studio" });
  expect((await request.get("/studio-icon-192.png")).headers()["content-type"]).toContain("image/png");
  const sw = await request.get("/studio-sw.js");
  expect(sw.status()).toBe(200);
  expect(await sw.text()).not.toContain("/api/");
  expect((await request.get("/studio-offline.html")).status()).toBe(200);

  const ctx = await browser.newContext({ httpCredentials: { username: "owner", password }, viewport: { width: 390, height: 780 }, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto("/studio/today");
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  expect(await noOverflow(page)).toBeLessThanOrEqual(0);
  const reg = await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const r = await navigator.serviceWorker.getRegistration("/studio");
    return r?.scope ?? "";
  });
  expect(reg).toMatch(/\/studio$/);
  await shot(page, "p18-today-390");
  for (const w of [320, 768, 1440]) {
    await page.setViewportSize({ width: w, height: 800 });
    for (const [path, ready] of [["/studio/today", "#pt-replies, .pt-empty, .st-empty, .pt-group"], ["/studio/team", "#aud-h"], ["/studio/integrations", "#off-h"]]) {
      await page.goto(path);
      await expect(page.locator("main h1")).toBeVisible();
      await expect(page.locator(ready).first()).toBeVisible();
      expect(await noOverflow(page), `${path} at ${w}: ${(await culprits(page)).join(" | ")}`).toBeLessThanOrEqual(0);
    }
  }
  await ctx.close();
});

test("existing owner login and APIs are unchanged; anonymous and forged sessions get nothing", async ({ request, baseURL }) => {
  const auth = { Authorization: "Basic " + Buffer.from("owner:" + password).toString("base64") };
  expect((await request.get("/api/studio/dashboard", { headers: auth })).status()).toBe(200);
  expect((await request.get("/api/studio/dashboard")).status()).toBe(401);
  expect((await request.get("/api/studio/dashboard", { headers: { Cookie: "studio_session=" + "a".repeat(43) } })).status()).toBe(401);
  expect((await request.get("/api/studio/team", { headers: { Cookie: "studio_session=" + "a".repeat(43), "x-studio-role": "owner" } })).status()).toBe(401);
  const login = await request.post("/api/studio/session", { data: { op: "login", email: "nobody@team.test", password: "wrong-password-xx" }, headers: { Origin: baseURL! } });
  expect(login.status()).toBe(401);
  expect(login.headers()["set-cookie"]).toBeUndefined();
  const evil = await request.post("/api/studio/session", { data: { op: "login", email: "a@b.test", password: "x" }, headers: { Origin: "https://evil.example" } });
  expect(evil.status()).toBe(400);
});
