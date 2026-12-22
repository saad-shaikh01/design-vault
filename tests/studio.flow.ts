import { unzipSync, strFromU8 } from "fflate";
import { test, expect } from "@playwright/test";
const owner = {
  username: "owner",
  password: process.env.STUDIO_TEST_PASSWORD!,
};
const auth = {
  Authorization:
    "Basic " + Buffer.from("owner:" + owner.password).toString("base64"),
};
test("import → generate → pitch → outreach → client approval → revoke", async ({
  page,
  browser,
  request,
  baseURL,
}) => {
  const client = await browser.newPage({
    baseURL,
    viewport: { width: 390, height: 844 },
  });
  expect((await client.request.get("/api/studio")).status()).toBe(401);
  expect((await client.request.get("/explore")).status()).toBe(401);
  await page.context().setHTTPCredentials(owner);
  await page.goto("/");
  await page.getByRole("link", { name: "Client Studio" }).click();
  await expect(page).toHaveURL(/\/studio$/);
  const click = async (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page
    .getByRole("navigation", { name: "Studio" })
    .getByRole("link", { name: "Add leads" })
    .click();
  await page
    .getByLabel("CSV data")
    .fill(
      "name,industry,state,city,services\nNorth Place,Roofing,Missing,Austin,Repairs",
    );
  await click("Import CSV");
  await expect(page).toHaveURL(/\/studio\/leads$/);
  await page
    .getByRole("link", { name: "North Place" })
    .click({ timeout: 8000 });
  await click("Website");
  await expect(
    page.getByRole("button", { name: "Copy provider: Local template · no API" }),
  ).toBeVisible();
  await expect(page.getByText("Download Codex brief ZIP")).toBeVisible();
  await click("Generate website");
  await expect(
    page
      .frameLocator("iframe")
      .getByRole("heading", { name: "Repairs in Austin" }),
  ).toBeVisible();
  const {
    leads: [l],
  } = await (await request.get("/api/studio", { headers: auth })).json();
  const zip = await request.get("/api/studio?id=" + l.id + "&zip=1", {
    headers: auth,
  });
  expect((await zip.body()).subarray(0, 2).toString()).toBe("PK");
  await click("Pitch");
  await page.getByLabel("Total USD").fill("1500");
  await page.getByLabel("Timeline").fill("2 weeks");
  await page.getByLabel(/I reviewed/).check();
  await click("Publish private link");
  const url = await page
    .getByText("Open private preview", { exact: false })
    .getAttribute("href");
  await click("Outreach");
  await expect(page.getByLabel("Message")).toHaveValue(/North Place/);
  const pack = unzipSync(
    new Uint8Array(
      await (
        await request.get("/api/studio?id=" + l.id + "&codex=1", {
          headers: auth,
        })
      ).body(),
    ),
  );
  expect(strFromU8(pack["brief.json"])).toContain("North Place");
  expect(strFromU8(pack["START-HERE.md"])).toContain("separate client folder");
  expect(pack["draft/index.html"]).toBeDefined();
  for (const entry of Object.values(pack))
    expect(strFromU8(entry)).not.toContain(url!.split("/").pop()!);
  await click("Record as sent");
  await expect(page.getByText(/Contacted ·/)).toBeVisible();
  await client.goto(url!);
  await expect(
    client.getByRole("heading", { name: /A new website/ }),
  ).toBeVisible();
  expect(
    await client.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await client.getByLabel("Your name").fill("Alex");
  await client.getByText("Accept proposal").click();
  await expect(client.getByText("Proposal accepted by Alex")).toBeVisible();
  await client.getByLabel("Your name").fill("Alex");
  await client.getByText("Approve design").click();
  await expect(client.getByText("Design approved by Alex")).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Won ·/)).toBeVisible();
  await click("Project");
  await expect(page.getByText(/Approved by Alex · Payment/)).toBeVisible();
  await click("Revoke link");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Revoke link" })
    .click();
  await expect(page.getByRole("button", { name: "Revoke link" })).toHaveCount(0);
  expect((await client.request.get(url!)).status()).toBe(404);
  await client.close();
});

test("existing site comparison, batch generation and opt-out", async ({
  request,
  baseURL,
  browser,
}) => {
  const headers = { ...auth, Origin: baseURL! };
  const post = async (data: Record<string, unknown>) => {
    const result = await request.post("/api/studio", { data, headers });
    expect(result.ok(), await result.text()).toBeTruthy();
    return result.json();
  };
  const { id } = await post({
    op: "create",
    name: "Mock Coffee",
    website: "https://example.com",
    industry: "Coffee",
  });
  const batch = await post({ op: "batch", ids: [id] });
  const lead = batch.leads.find((p: { id: string }) => p.id === id);
  expect(lead.demo.reference).toBe("COF-001");
  if (process.env.FFMPEG_PATH) {
    const video = await request.post("/api/studio", {
      headers,
      data: { op: "video", id, version: lead.version },
    });
    expect(video.status()).toBe(200);
    expect((await video.body()).subarray(4, 8).toString()).toBe("ftyp");
  }
  const upload = await request.post("/api/studio", {
    headers,
    multipart: {
      op: "upload",
      kind: "mobile",
      id,
      version: lead.version,
      file: {
        name: "before.png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aOQAAAAASUVORK5CYII=",
          "base64",
        ),
      },
    },
  });
  expect(upload.ok(), await upload.text()).toBeTruthy();
  const data = await post({
    op: "publish",
    id,
    version: lead.version + 1,
    scope: "Demo",
    price: 500,
    timeline: "2 weeks",
    days: 1,
  });
  const s = data.leads.find((p: { id: string }) => p.id === id).share;
  const url = "/p/" + s.token;
  const client = await browser.newPage({ baseURL });
  await client.goto(url);
  await expect(client.getByRole("slider")).toBeVisible();
  await client.getByRole("slider").press("ArrowRight");
  await expect(client.getByRole("slider")).toHaveValue("51");
  await client.getByText("Stop outreach and close link").click();
  await expect(client.getByText(/Your preference is saved/)).toBeVisible();
  expect((await request.get(url + "/home")).status()).toBe(404);
  await client.close();
});

test("local workspace lists providers, quota info and dataset input", async ({
  page,
}) => {
  await page.context().setHTTPCredentials(owner);
  await page.goto("/studio");
  const nav = page.getByRole("navigation", { name: "Studio" });
  await nav.getByRole("link", { name: "Discover" }).click();
  await expect(page.getByLabel("Dataset ID")).toBeVisible();
  await nav.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByText("Local Lighthouse")).toBeVisible();
  await expect(page.getByText("Google Places")).toBeVisible();
});
