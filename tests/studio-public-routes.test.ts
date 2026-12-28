import { test, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";
(await import("node:module")).createRequire(import.meta.url)("node:sqlite"); // vite cannot resolve node:sqlite itself
import { NextRequest } from "next/server";
import { closeDb } from "../lib/studio/store";
import { clearLimits, limits, surface } from "../lib/studio/security/limit";
import { newToken } from "../lib/studio/team/crypto";
import { allowed, type Role } from "../lib/studio/team/roles";
import { acceptInvitation, createInvitation, login } from "../lib/studio/team/users";
import { proxy } from "../proxy";

/**
 * Integration review of every route outside the owner's own screens (P7, P9, P11, P14, P15, P17, P18): each one is either
 * consciously public (the credential is named) or behind the owner / teammate login, and every owner API route has a
 * reviewed role. A phase that adds a route must add it here.
 */
const dir = "exports/studio-public-routes-test-" + randomUUID();
const password = "test-password-" + "x".repeat(20);
const origin = "http://studio.test";
const root = process.cwd();
const hex = (n: number) => "a1".repeat(n).slice(0, n);
const req = (path: string, init: ConstructorParameters<typeof NextRequest>[1] = {}) => new NextRequest(origin + path, init);
const passes = (res: Response) => res.headers.get("x-middleware-next") === "1";

beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  process.env.STUDIO_PASSWORD = password;
  process.env.STUDIO_TRUST_PROXY = "1";
});
afterAll(() => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.STUDIO_PASSWORD;
  delete process.env.STUDIO_TRUST_PROXY;
});
beforeEach(() => clearLimits());

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const rel = (f: string) => relative(root, f).replace(/\\/g, "/");
const files = walk(join(root, "app")).map(rel);
const routeFiles = files.filter((f) => /\/route\.ts$/.test(f));
const pageFiles = files.filter((f) => /\/page\.tsx$/.test(f));

// ---- A. public surfaces --------------------------------------------------------------------------------
/** Every route file outside /studio and /api/studio, with the credential that protects it. */
const PUBLIC: Record<string, { credential: string; samples: string[]; limit?: string }> = {
  "app/u/[token]/route.ts": { credential: "48-hex unsubscribe token", samples: [`/u/${hex(48)}`], limit: "unsubscribe" },
  "app/p/[token]/[[...part]]/route.ts": { credential: "48-hex pitch token (+ optional password, P11)", samples: [`/p/${hex(48)}`, `/p/${hex(48)}/video`, `/p/${hex(48)}/t`], limit: "pitch" },
  "app/q/[token]/[[...part]]/route.ts": { credential: "48-hex proposal token (P14)", samples: [`/q/${hex(48)}`, `/q/${hex(48)}/pdf`], limit: "document" },
  "app/i/[token]/[[...part]]/route.ts": { credential: "48-hex invoice token (P14)", samples: [`/i/${hex(48)}`, `/i/${hex(48)}/pdf`], limit: "document" },
  "app/portal/[token]/[[...part]]/route.ts": { credential: "48-hex portal link token (P15)", samples: [`/portal/${hex(48)}`, `/portal/${hex(48)}/file/${hex(24)}`], limit: "portal" },
  "app/d/[slug]/[[...path]]/route.ts": { credential: "unguessable demo slug (P11)", samples: [`/d/d${hex(24)}`, `/d/d${hex(24)}/index.html`, `/d/d${hex(24)}/css/site.css`], limit: "demo" },
  "app/api/health/route.ts": { credential: "none: liveness only, no data (P9)", samples: ["/api/health"] },
  "app/api/studio/webhooks/resend/route.ts": { credential: "Svix HMAC signature (P7)", samples: ["/api/studio/webhooks/resend"], limit: "webhook" },
  "app/api/studio/webhooks/whatsapp/route.ts": { credential: "X-Hub-Signature-256 HMAC (P7)", samples: ["/api/studio/webhooks/whatsapp"], limit: "webhook" },
  "app/api/studio/invite/route.ts": { credential: "single-use invitation token (P18)", samples: ["/api/studio/invite"], limit: "session" },
  "app/api/v1/leads/route.ts": { credential: "hashed Bearer API key with scopes (P18)", samples: ["/api/v1/leads"], limit: "api" },
  "app/api/v1/leads/[id]/route.ts": { credential: "hashed Bearer API key with scopes (P18)", samples: ["/api/v1/leads/x"], limit: "api" },
  "app/api/v1/messages/route.ts": { credential: "hashed Bearer API key with scopes (P18)", samples: ["/api/v1/messages"], limit: "api" },
  "app/api/v1/me/route.ts": { credential: "hashed Bearer API key (P18)", samples: ["/api/v1/me"], limit: "api" },
};
/** Pages and routes that the owner or a teammate reaches only after signing in. */
const BEHIND_LOGIN_ROUTES = ["app/api/studio/route.ts", "app/api/studio/session/route.ts"]; // session POST (sign in/out) is public by design, see below
const VAULT_PAGES = ["app/page.tsx", "app/explore/page.tsx", "app/preview/[id]/[[...slug]]/page.tsx", "app/template/[id]/page.tsx"];

test("every route file outside the owner trees is classified as public (with its credential) or owner-only", () => {
  const outside = routeFiles.filter((f) => !f.startsWith("app/api/studio/") || f.startsWith("app/api/studio/webhooks/") || f === "app/api/studio/invite/route.ts");
  const unknown = outside.filter((f) => !(f in PUBLIC));
  expect(unknown, `classify these public routes in tests/studio-public-routes.test.ts: ${unknown.join(", ")}`).toEqual([]);
  for (const f of Object.keys(PUBLIC)) expect(routeFiles, f + " no longer exists").toContain(f);
  // pages outside /studio are the vault's own screens: owner login applies when STUDIO_PASSWORD is set
  const strayPages = pageFiles.filter((f) => !f.startsWith("app/studio/") && !VAULT_PAGES.includes(f));
  expect(strayPages, "new page outside /studio: decide public or owner").toEqual([]);
  expect(BEHIND_LOGIN_ROUTES.every((f) => routeFiles.includes(f))).toBe(true);
});

test("the proxy lets exactly the public surfaces through without a login, and rate limits each", () => {
  for (const [file, spec] of Object.entries(PUBLIC)) {
    for (const path of spec.samples) {
      clearLimits();
      const res = proxy(req(path, { method: file.includes("webhooks") || file.includes("invite") ? "POST" : "GET" }));
      expect(res.status, `${file} ${path} must be reachable without sign-in`).not.toBe(401);
      expect(passes(res), `${file} ${path}`).toBe(true);
    }
    if (spec.limit) expect(surface(spec.samples[0]), `${spec.samples[0]} must be rate limited`).toBe(spec.limit);
  }
  expect(Object.keys(limits())).toEqual(expect.arrayContaining(["unsubscribe", "pitch", "webhook", "session", "api", "document", "portal", "demo"]));
  // malformed tokens do not match the public patterns, so they need the login (and so cannot probe the routes)
  for (const bad of ["/p/short", `/q/${hex(47)}`, `/i/${hex(48)}/other`, "/portal/nothex", `/portal/${hex(48)}/file/x`, "/d/other/index.html", `/u/${hex(48)}/x`])
    expect(proxy(req(bad)).status, bad).toBe(401);
  // the owner screens of the same phases are not public
  for (const owner of ["/studio", "/studio/billing", "/studio/projects", "/studio/compliance", "/studio/sourcing", "/api/studio/portal", "/api/studio/billing", "/api/studio/compliance"])
    expect(proxy(req(owner)).status, owner).toBe(401);
});

test("public routes that change data carry a same-origin check, a token check and their own limiter", () => {
  const src = (f: string) => readFileSync(join(root, f), "utf8");
  // proposal and portal handlers live in lib; the route files only delegate
  const billing = src("lib/studio/billing/public.ts");
  const portal = src("lib/studio/portal/public.ts");
  expect(billing).toMatch(/localPost\(/);
  expect(billing).toMatch(/validToken\(/);
  expect(portal).toMatch(/localPost\(/);
  expect(portal).toMatch(/portalLimiter\.take/);
  expect(src("app/p/[token]/[[...part]]/route.ts")).toMatch(/localPost\(/);
  expect(src("app/api/studio/webhooks/resend/route.ts")).toMatch(/verif|signature/i);
  expect(src("app/api/studio/webhooks/whatsapp/route.ts")).toMatch(/verif|signature/i);
  // invoices are read-only for the client (no POST handler)
  expect(src("app/i/[token]/[[...part]]/route.ts")).not.toMatch(/export\s+async\s+function\s+POST/);
  expect(src("app/d/[slug]/[[...path]]/route.ts")).not.toMatch(/export\s+async\s+function\s+POST/);
});

// ---- B. every owner API route has a reviewed role --------------------------------------------------------
type Policy = "owner" | "sales" | "viewer-read";
/** Reviewed in the integration pass. owner: teammates are refused; sales: sales yes, viewer no; viewer-read: viewer may GET. */
const POLICY: Record<string, Policy> = {
  "/api/studio": "sales", // main route: paid and destructive ops are owner-only inside (ownerOps)
  "/api/studio/analytics": "viewer-read",
  "/api/studio/assist": "sales", // P13: local engine by default; cloud use is switched on by the owner in Settings
  "/api/studio/backup": "owner",
  "/api/studio/billing": "owner", // P14
  "/api/studio/billing/pdf": "owner",
  "/api/studio/compliance": "owner", // P17: erase, export, retention
  "/api/studio/crm": "sales", // P16
  "/api/studio/crm/leads/[id]": "sales",
  "/api/studio/dashboard": "viewer-read",
  "/api/studio/inbox": "viewer-read",
  "/api/studio/integrations": "owner",
  "/api/studio/leads": "viewer-read",
  "/api/studio/leads/[id]": "viewer-read",
  "/api/studio/me": "viewer-read",
  "/api/studio/messages": "viewer-read",
  "/api/studio/messaging": "owner",
  "/api/studio/notifications": "owner", // P12
  "/api/studio/pitch": "sales", // P11
  "/api/studio/portal": "owner", // P15
  "/api/studio/portal/file": "owner",
  "/api/studio/portal/upload": "owner",
  "/api/studio/sequences": "viewer-read",
  "/api/studio/session": "viewer-read",
  "/api/studio/sourcing": "sales", // P10
  "/api/studio/suppression": "owner",
  "/api/studio/team": "owner",
  "/api/studio/templates": "viewer-read",
};
const apiPath = (f: string) => "/" + f.replace(/^app\//, "").replace(/\/route\.ts$/, "");
const ownerApi = routeFiles.map(apiPath).filter((p) => p.startsWith("/api/studio") && !p.startsWith("/api/studio/webhooks/") && p !== "/api/studio/invite");

test("every owner API route has a reviewed role, and the role matrix agrees with it", () => {
  const missing = ownerApi.filter((p) => !(p in POLICY));
  expect(missing, `give these a role in tests/studio-public-routes.test.ts and lib/studio/team/roles.ts: ${missing.join(", ")}`).toEqual([]);
  for (const p of Object.keys(POLICY)) expect(ownerApi, p + " no longer exists").toContain(p);
  for (const [p, policy] of Object.entries(POLICY)) {
    const concrete = p.replace(/\[id\]/g, "abc");
    const self = p === "/api/studio/me" || p === "/api/studio/session";
    expect(allowed("owner", "POST", concrete)).toBe(true);
    if (policy === "owner") {
      expect(allowed("sales", "GET", concrete), "sales GET " + p).toBe(false);
      expect(allowed("sales", "POST", concrete), "sales POST " + p).toBe(false);
      expect(allowed("viewer", "GET", concrete), "viewer GET " + p).toBe(false);
    } else {
      expect(allowed("sales", "POST", concrete), "sales POST " + p).toBe(true);
      expect(allowed("viewer", "POST", concrete), "viewer POST " + p).toBe(self);
      expect(allowed("viewer", "GET", concrete), "viewer GET " + p).toBe(policy === "viewer-read");
    }
  }
  // the matching owner pages
  for (const page of ["/studio/billing", "/studio/projects", "/studio/compliance", "/studio/notifications", "/studio/sources", "/studio/team", "/studio/settings"]) {
    expect(allowed("sales", "GET", page), page).toBe(false);
    expect(allowed("viewer", "GET", page), page).toBe(false);
  }
  for (const page of ["/studio/leads", "/studio/crm", "/studio/sourcing", "/studio/outbox"]) expect(allowed("sales", "GET", page), page).toBe(true);
});

test("every owner API route refuses anonymous callers, and owner-only ones refuse teammates, server-side", async () => {
  const mkPerson = (role: "sales" | "viewer") => {
    const email = `${role}-${randomUUID().slice(0, 6)}@team.test`;
    createInvitation({ id: "owner", name: "Owner", role: "owner" as Role }, { email, role });
    const inv = createInvitation({ id: "owner", name: "Owner", role: "owner" as Role }, { email: "x" + email, role });
    acceptInvitation(inv.token, { name: role, password: "a-long-password-1" });
    const s = login("x" + email, "a-long-password-1", { ip: "203.0.113.5" });
    return { cookie: `studio_session=${s.token}; studio_csrf=${s.csrf}`, csrf: s.csrf };
  };
  const sales = mkPerson("sales");
  const viewer = mkPerson("viewer");
  const call = (path: string, method: string, who?: { cookie: string; csrf: string }) =>
    new Request(origin + path, {
      method,
      headers: { host: "studio.test", origin, "content-type": "application/json", ...(who ? { cookie: who.cookie, "x-csrf-token": who.csrf } : {}) },
      body: method === "POST" ? "{}" : undefined,
    });
  let checked = 0;
  for (const file of routeFiles.filter((f) => ownerApi.includes(apiPath(f)))) {
    const p = apiPath(file);
    if (p === "/api/studio/session") continue; // sign-in itself: covered by the P18 suite
    const mod = (await import(/* @vite-ignore */ "../" + file)) as Record<string, (r: Request, c?: unknown) => Promise<Response>>;
    const concrete = p.replace(/\[id\]/g, "abc");
    const ctx = { params: Promise.resolve({ id: "abc" }) };
    for (const method of ["GET", "POST"]) {
      const h = mod[method];
      if (!h) continue;
      const anon = await h(call(concrete, method), ctx);
      expect(anon.status, `anonymous ${method} ${p}`).toBe(401);
      if (POLICY[p] === "owner") {
        for (const [name, who] of [["sales", sales], ["viewer", viewer]] as const)
          expect((await h(call(concrete, method, who), ctx)).status, `${name} ${method} ${p}`).toBe(403);
      }
      if (method === "POST" && POLICY[p] !== "owner" && p !== "/api/studio/me")
        expect((await h(call(concrete, method, viewer), ctx)).status, `viewer POST ${p}`).toBe(403);
      checked++;
    }
  }
  expect(checked).toBeGreaterThanOrEqual(30);
});
