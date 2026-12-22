import { test, expect, type Page } from "@playwright/test";
import { SMTPServer } from "smtp-server";
import { mkdirSync } from "node:fs";

/**
 * P4 email delivery UI. The only server is an in-process SMTP sink on loopback (port 2599, see
 * playwright.studio.ts); nothing is sent to any real provider.
 */
const owner = { username: "owner", password: process.env.STUDIO_TEST_PASSWORD! };
const auth = { Authorization: "Basic " + Buffer.from("owner:" + owner.password).toString("base64") };
const shots = process.env.STUDIO_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
};
const got: string[] = [];
let sink: SMTPServer;
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  sink = new SMTPServer({
    authOptional: false,
    allowInsecureAuth: true,
    disabledCommands: ["STARTTLS"],
    onAuth: (a, _s, cb) => (a.username === "sink" && a.password === "sink-pass" ? cb(null, { user: "sink" }) : cb(new Error("no"))),
    onData(stream, _s, cb) {
      const chunks: Buffer[] = [];
      stream.on("data", (c) => chunks.push(c));
      stream.on("end", () => {
        got.push(Buffer.concat(chunks).toString("utf8"));
        cb();
      });
    },
  });
  await new Promise<void>((r) => sink.listen(2599, "127.0.0.1", r));
});
test.afterAll(async () => {
  await new Promise<void>((r) => sink.close(() => r()));
});

test("email settings: mock by default, real sending needs an explicit confirmation, test email reaches the sink", async ({ page, request }) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio/settings");
  const toast = page.getByRole("region", { name: "Notifications" });
  const section = page.getByRole("region", { name: "Email delivery" });
  await expect(section.getByRole("status").first()).toContainText("Mock mode");
  await expect(section.getByRole("button", { name: "Turn real sending on…" })).toBeDisabled();
  // required sender info first
  await page.getByLabel("Sender name").fill("Saad Studio");
  await page.getByLabel("Postal address").fill("1 High Street, Leeds, UK");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(toast).toContainText("Settings saved");

  // styled provider dropdown: keyboard open, Escape closes and restores focus, outside click closes
  const provider = section.getByRole("button", { name: /^Provider: Mock/ });
  await provider.focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("listbox", { name: "Provider" });
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(provider).toBeFocused();
  await provider.click();
  await expect(list).toBeVisible();
  await section.getByRole("heading", { name: "Email delivery" }).click();
  await expect(list).toBeHidden();
  await provider.click();
  await page.getByRole("option", { name: "SMTP server" }).click();
  await section.getByLabel("From address").fill("saad@studio.example");
  await section.getByLabel("Reply-to address (optional)").fill("hello@studio.example");
  await section.getByLabel("Shortest gap between emails (seconds)").fill("0");
  await section.getByLabel("Longest gap (seconds)").fill("0");
  await section.getByRole("button", { name: "Save email settings" }).click();
  await expect(toast).toContainText("Settings saved");
  await expect(section).toContainText("Server credentials found");
  await expect(section.getByRole("status").first()).toContainText("Mock mode");
  await shot(page, "p4-settings-mock");

  // the API refuses to turn real sending on without the confirmation flag
  const bad = await request.post("/api/studio/messaging", {
    data: { op: "settings", realSending: true },
    headers: { ...auth, Origin: new URL(page.url()).origin },
  });
  expect(bad.status()).toBeGreaterThanOrEqual(400);

  // Escape on the confirm dialog keeps real sending off
  await section.getByRole("button", { name: "Turn real sending on…" }).click();
  const dialog = page.getByRole("dialog", { name: "Turn real email sending on?" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("delivered to real people");
  await shot(page, "p4-confirm-live");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(section.getByRole("status").first()).toContainText("Mock mode");
  // confirm
  await section.getByRole("button", { name: "Turn real sending on…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Turn real sending on" }).click();
  await expect(section.getByRole("status").first()).toContainText("Live mode");
  await expect(section.getByRole("status").first()).toContainText("Warm-up day 1: at most 5 emails today");
  await shot(page, "p4-settings-live");
  // the dashboard shows the live mode too
  await page.goto("/studio");
  await expect(page.getByRole("list", { name: "Warnings" })).toContainText("Email is in live mode through SMTP");
  await expect(page.getByRole("list", { name: "Warnings" })).not.toContainText("Provider is in mock mode");

  // test email goes to the local sink, only to the owner's own address
  await page.goto("/studio/settings");
  const test = page.getByRole("form", { name: "Send a test email to yourself" });
  await test.getByLabel("Send a test email to myself").fill("someone@else.test");
  await test.getByRole("button", { name: "Send test email" }).click();
  await expect(toast).toContainText("your own");
  await test.getByLabel("Send a test email to myself").fill("hello@studio.example");
  await test.getByRole("button", { name: "Send test email" }).click();
  await expect(toast).toContainText("Test email sent");
  await expect.poll(() => got.length).toBe(1);
  expect(got[0]).toContain("List-Unsubscribe-Post");
  expect(got[0]).toContain("1 High Street, Leeds, UK");

  // credentials are never in the page or the API payload
  const payload = await (await request.get("/api/studio/messaging", { headers: auth })).text();
  expect(payload).not.toContain("sink-pass");
  expect(await page.content()).not.toContain("sink-pass");

  // turn it off again so later tests stay on the mock
  await section.getByRole("button", { name: "Turn real sending off" }).click();
  await expect(section.getByRole("status").first()).toContainText("Mock mode");
  await expect(section.getByRole("button", { name: "Turn real sending on…" })).toBeEnabled();
});

test("reduced motion and no overflow on the settings page at every width", async ({ page }) => {
  await page.context().setHTTPCredentials(owner);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const w of [320, 768, 1440, 1920, 2560]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto("/studio/settings");
    await expect(page.getByRole("heading", { name: "Email delivery" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `settings at ${w}`).toBeLessThanOrEqual(0);
    if (w === 320 || w === 1440) await shot(page, `p4-settings-${w}`);
  }
  // the confirm dialog opens without animation under reduced motion
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio/settings");
  await page.getByRole("button", { name: /^Provider:/ }).click();
  await page.getByRole("option", { name: "Resend" }).click();
  await page.getByLabel("From address").fill("saad@studio.example");
  await page.getByRole("button", { name: "Save email settings" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Settings saved");
  await expect(page.getByText("Server credentials missing: RESEND_API_KEY")).toBeVisible();
  await page.getByRole("button", { name: "Turn real sending on…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const anim = await dialog.evaluate((el) => getComputedStyle(el).animationName);
  expect(["none", ""].includes(anim) || (await dialog.evaluate((el) => parseFloat(getComputedStyle(el).animationDuration) < 0.01))).toBeTruthy();
  await page.keyboard.press("Escape");
});
