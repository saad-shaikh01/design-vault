import { test, expect } from "@playwright/test";

/** P9 hardening against the built server. Each probe uses its own X-Forwarded-For (the suite runs with STUDIO_TRUST_PROXY=1) so limits never leak into other flows. */
const password = process.env.STUDIO_TEST_PASSWORD!;
const basic = (p: string) => "Basic " + Buffer.from("owner:" + p).toString("base64");
const auth = { Authorization: basic(password) };
const ip = (n: number) => ({ "X-Forwarded-For": `203.0.113.${n}` });

test("health is public, minimal and uncached", async ({ request }) => {
  const r = await request.get("/api/health");
  expect(r.status()).toBe(200);
  const body = await r.json();
  expect(Object.keys(body).sort()).toEqual(["schema", "status", "worker"]);
  expect(body.status).toBe("ok");
  expect(r.headers()["cache-control"]).toContain("no-store");
});

test("security headers on Studio pages, API and public pages", async ({ request }) => {
  const page = await request.get("/studio", { headers: auth });
  expect(page.status()).toBe(200);
  const h = page.headers();
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-frame-options"]).toBe("SAMEORIGIN");
  expect(h["referrer-policy"]).toBe("same-origin");
  expect(h["permissions-policy"]).toContain("camera=()");
  expect(h["content-security-policy"]).toContain("frame-ancestors 'self'");
  expect(h["cache-control"]).toContain("no-store");
  expect(h["set-cookie"]).toBeUndefined();
  const pub = await request.get("/u/" + "c".repeat(48), { headers: ip(10) });
  expect(pub.status()).toBe(404);
  expect(pub.headers()["x-content-type-options"]).toBe("nosniff");
  expect(pub.headers()["x-robots-tag"]).toContain("noindex");
  expect(pub.headers()["content-security-policy"]).toContain("default-src 'none'"); // the route's own stricter policy is kept
});

test("owner routes refuse anonymous callers and cross-site mutations", async ({ request, baseURL }) => {
  expect((await request.get("/api/studio")).status()).toBe(401);
  expect((await request.get("/api/studio/analytics")).status()).toBe(401);
  expect((await request.get("/studio/leads")).status()).toBe(401);
  const evil = await request.post("/api/studio/suppression", { headers: { ...auth, Origin: "https://evil.example" }, data: { op: "add", email: "x@example.com" } });
  expect(evil.status()).toBe(400);
  const noOrigin = await request.post("/api/studio/suppression", { headers: auth, data: { op: "add", email: "x@example.com" } });
  expect(noOrigin.status()).toBe(400);
  const cross = await request.post("/api/studio/suppression", { headers: { ...auth, Origin: baseURL!, "Sec-Fetch-Site": "cross-site" }, data: {} });
  expect(cross.status()).toBe(400);
});

test("unsubscribe pages are rate limited per address and recover for other addresses", async ({ request }) => {
  const token = "d".repeat(48);
  let blocked = 0;
  let retry = "";
  for (let i = 0; i < 40; i++) {
    const r = await request.get("/u/" + token, { headers: ip(21) });
    if (r.status() === 429) {
      blocked++;
      retry = r.headers()["retry-after"];
    } else expect(r.status()).toBe(404);
  }
  expect(blocked).toBeGreaterThan(5);
  expect(Number(retry)).toBeGreaterThan(0);
  expect((await request.get("/u/" + token, { headers: ip(22) })).status()).toBe(404);
});

test("pitch routes are rate limited per address", async ({ request }) => {
  const token = "e".repeat(48);
  const statuses = new Set<number>();
  for (let i = 0; i < 200; i++) statuses.add((await request.get("/p/" + token, { headers: ip(31) })).status());
  expect(statuses.has(429)).toBe(true);
  expect(statuses.has(404)).toBe(true);
});

test("repeated wrong passwords lock the address out, even for the right password", async ({ request }) => {
  const h = ip(41);
  for (let i = 0; i < 10; i++) expect((await request.get("/api/studio/analytics", { headers: { ...h, Authorization: basic("wrong-password-" + i) } })).status()).toBe(401);
  const locked = await request.get("/api/studio/analytics", { headers: { ...h, ...auth } });
  expect(locked.status()).toBe(429);
  expect(locked.headers()["retry-after"]).toBeTruthy();
  expect((await request.get("/api/studio/analytics", { headers: { ...ip(42), ...auth } })).status()).toBe(200);
});

test("webhooks stay reachable, reject unsigned or oversized bodies, and never 5xx", async ({ request }) => {
  const unsigned = await request.post("/api/studio/webhooks/resend", { headers: ip(51), data: { type: "email.bounced" } });
  expect(unsigned.status()).toBeLessThan(500);
  expect(unsigned.status()).not.toBe(200);
  const big = await request.post("/api/studio/webhooks/whatsapp", { headers: { ...ip(52), "Content-Type": "text/plain" }, data: "x".repeat(1_100_000) });
  expect(big.status()).toBe(413);
});

test("API errors do not leak internals or secrets", async ({ request, baseURL }) => {
  const r = await request.post("/api/studio", { headers: { ...auth, Origin: baseURL!, ...ip(61) }, data: { op: "no-such-op" } });
  expect(r.status()).toBe(400);
  const text = await r.text();
  expect(text).not.toContain(password);
  expect(text).not.toMatch(/SQLITE|node_modules|[A-Z]:\\\\|\/home\//);
});
