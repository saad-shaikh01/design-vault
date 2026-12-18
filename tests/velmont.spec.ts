import { test, expect } from "@playwright/test";
const home = "/preview/WAT-001";
test("follow a reference through the loupe and a private viewing", async ({
  page,
}) => {
  await page.goto(home);
  await page.getByRole("button", { name: "Next edition" }).click();
  await expect(page.locator("h1")).toContainText("Minuit");
  await page.getByRole("link", { name: "Discover the watch" }).click();
  await expect(page).toHaveURL(/\/minuit$/);
  const crown = page.getByRole("button", { name: "Crown" });
  await crown.click();
  await expect(crown).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "Request a viewing" }).click();
  await expect(page.getByRole("radio", { name: "Minuit" })).toBeChecked();
  await page.getByRole("radio", { name: "Video call" }).check();
  const review = page.getByRole("button", { name: "Review request" });
  await review.click();
  await expect(page.getByLabel("Full name")).toBeFocused();
  await page.getByLabel("Full name").fill("Sample Collector");
  await page.getByLabel("Email address").fill("sample@example.com");
  await page.getByLabel("Preferred time").fill("Wednesday 15:00 UTC");
  await review.click();
  await expect(
    page.getByRole("heading", { name: "Your request" }),
  ).toBeFocused();
  await expect(page.getByText(/Video consultation/)).toContainText("VM 02.WG");
  await page.getByRole("button", { name: "Edit details" }).click();
  await expect(page.getByLabel("Full name")).toHaveValue("Sample Collector");
  await review.click();
  const file = page.waitForEvent("download");
  await page.getByText("Download request").click();
  expect((await file).suggestedFilename()).toBe("Velmont-viewing.txt");
});
test("keyboard navigation, manual phase and motion preference", async ({
  page,
}) => {
  await page.goto(home);
  const menu = page.getByRole("button", { name: "Open menu" });
  await menu.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  const phase = page.getByRole("slider");
  await phase.focus();
  await phase.press("Home");
  await expect(phase).toHaveValue("0");
  const movement = page.locator("#section-movement");
  await movement.evaluate((el) => el.scrollIntoView());
  await expect
    .poll(() => movement.evaluate((e) => e.style.getPropertyValue("--iris")))
    .toBe("0%");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect
    .poll(() => movement.evaluate((e) => e.style.getPropertyValue("--iris")))
    .toBe("112%");
  await expect(phase).toHaveValue("0");
});
test("touch navigation and responsive reflow", async ({ browser }) => {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  await page.goto(home);
  await page.getByRole("button", { name: "Previous edition" }).tap();
  await expect(page.locator("h1")).toContainText("Ivoire");
  await page.getByRole("button", { name: "Open menu" }).tap();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.touchscreen.tap(790, 210);
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByText("Delivery and fitting").tap();
  await expect(page.getByText(/insured delivery/)).toBeVisible();
  await page.close();
});
