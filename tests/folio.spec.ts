import { test, expect } from "@playwright/test";
test("Folio campaign navigation and local brief", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/preview/DMA-001");
  await page.getByRole("button", { name: "Next project" }).press("Enter");
  await page.getByRole("link", { name: /Tone — Email/ }).click();
  await expect(
    page.getByRole("heading", { name: "A second listen." }),
  ).toBeVisible();
  await page.getByText("Next campaign", { exact: false }).click();
  await expect(page).toHaveURL(/work\/sola$/);
  await page.getByText("Start a project", { exact: false }).click();
  await page.getByLabel("Brand").fill("Example");
  await page.getByLabel("Campaign goal").fill("Grow repeat orders");
  await page.getByRole("button", { name: /Prepare brief/ }).click();
  await expect(page.locator("pre")).toContainText("Grow repeat orders");
  const download = page.waitForEvent("download");
  await page.getByText(/Download brief/).click();
  expect((await download).suggestedFilename()).toBe("folio-brief.txt");
});
