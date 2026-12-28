import { test, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
(await import("node:module")).createRequire(import.meta.url)("node:sqlite"); // vite cannot resolve node:sqlite itself
import { NextRequest } from "next/server";
import { profile } from "../lib/studio/model";
import { add, closeDb, db, get, save } from "../lib/studio/store";
import { latest, schemaVersion } from "../lib/studio/migrate";
import { clearLimits } from "../lib/studio/security/limit";
import { hashPassword, newToken, verifyPassword } from "../lib/studio/team/crypto";
import { allowed, opAllowed, type Role } from "../lib/studio/team/roles";
import { acceptInvitation, createInvitation, inspectInvitation, listInvitations, listUsers, login, logout, lookupSession, resetPassword, revokeInvitation, setDisabled, setRole } from "../lib/studio/team/users";
import { audit, listAudit } from "../lib/studio/team/audit";
import { principalOf } from "../lib/studio/auth";
import { createKey, authKey, listKeys, revokeKey } from "../lib/studio/platform/apikeys";
import { EVENTS, MAX_ATTEMPTS, RETRY_SECONDS, checkUrl, createEndpoint, deleteEndpoint, emit, listDeliveries, processDeliveries, retryDelivery, rotateSecret, secretFor, sendTest, sign, updateEndpoint, verifySignature, type Transport } from "../lib/studio/platform/webhooks";
import { LocalDirStore, S3Store, defaultOffsite, getOffsite, offsiteDue, runOffsite, saveOffsite, type ObjectStore } from "../lib/studio/platform/offsite";
import { ingestInbound } from "../lib/studio/inbox/intake";
import { proxy } from "../proxy";

const dir = "exports/studio-p18-test-" + randomUUID();
const password = "test-password-" + "x".repeat(20);
const origin = "http://studio.test";
const t0 = new Date("2026-06-10T12:00:00Z");
const hours = (h: number) => new Date(t0.getTime() + h * 3_600_000);
const owner = { id: "owner", name: "Owner", role: "owner" as Role };
let n = 0;

beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  process.env.STUDIO_PASSWORD = password;
  process.env.STUDIO_TRUST_PROXY = "1";
  delete process.env.STUDIO_WEBHOOK_ALLOW_PRIVATE;
});
afterAll(() => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.STUDIO_PASSWORD;
  delete process.env.STUDIO_TRUST_PROXY;
});
beforeEach(() => clearLimits());

const newLead = (name = "Webhook Business " + (n + 1)) => {
  n++;
  const [id] = add([profile.parse({ name, industry: "Dental", city: "Leeds", contact: "Alex", email: `o${n}@hook${n}.test`, phone: "+4478300000" + String(n).padStart(2, "0"), state: "Missing" })]);
  return get(id);
};
/** A signed-in teammate: returns the cookie and CSRF header values exactly as the browser would send them. */
const person = (role: "sales" | "viewer", email = `${role}${++n}@team.test`) => {
  const inv = createInvitation(owner, { email, role });
  const user = acceptInvitation(inv.token, { name: role + " person", password: "a-long-password-1" });
  const s = login(email, "a-long-password-1", { ip: "203.0.113.5" });
  return { ...s, user, cookie: `studio_session=${s.token}; studio_csrf=${s.csrf}` };
};
const basic = "Basic " + Buffer.from("owner:" + password).toString("base64");
const call = (path: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) =>
  new Request(origin + path, {
    method: init.method ?? "GET",
    headers: { host: "studio.test", origin, "content-type": "application/json", ...(init.headers ?? {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

test("migrations 70-72 exist and the database is on the latest schema", () => {
  expect(latest).toBeGreaterThanOrEqual(72);
  expect(schemaVersion(db())).toBe(latest);
  for (const t of ["users", "sessions", "invitations", "audit_log", "api_keys", "webhook_endpoints", "webhook_deliveries", "backup_runs"])
    expect(db().prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(t), t).toBeTruthy();
});

// ---- passwords and tokens --------------------------------------------------------------------------
test("passwords use salted scrypt, verify, and reject short values", () => {
  const h = hashPassword("correct horse battery");
  expect(h.startsWith("scrypt$")).toBe(true);
  expect(h).not.toContain("correct horse");
  expect(hashPassword("correct horse battery")).not.toBe(h); // fresh salt
  expect(verifyPassword("correct horse battery", h)).toBe(true);
  expect(verifyPassword("correct horse batterz", h)).toBe(false);
  expect(verifyPassword("anything", "garbage")).toBe(false);
  expect(() => hashPassword("short")).toThrow(/at least 12/);
});

test("invitation lifecycle: single use, expiry, revoke, role fixed by the owner, never an owner invite", () => {
  const a = createInvitation(owner, { email: "New.Person@Team.test", role: "sales", hours: 24 }, t0);
  expect(a.token.length).toBeGreaterThanOrEqual(43); // 256 random bits
  expect(inspectInvitation(a.token, hours(1))).toEqual({ email: "new.person@team.test", role: "sales" });
  // stored only as a hash
  const stored = JSON.stringify(db().prepare("SELECT * FROM invitations").all());
  expect(stored).not.toContain(a.token);
  // too weak a password does not consume the link
  expect(() => acceptInvitation(a.token, { name: "N", password: "short" }, hours(2))).toThrow();
  expect(inspectInvitation(a.token, hours(2))).not.toBeNull();
  const user = acceptInvitation(a.token, { name: "New Person", password: "a-long-password-1" }, hours(2));
  expect(user.role).toBe("sales");
  expect(JSON.stringify(user)).not.toMatch(/scrypt|password/i);
  // single use
  expect(() => acceptInvitation(a.token, { name: "Again", password: "a-long-password-1" }, hours(3))).toThrow(/not valid/);
  expect(inspectInvitation(a.token, hours(3))).toBeNull();
  expect(listInvitations(hours(3)).find((i) => i.email === "new.person@team.test")?.status).toBe("used");

  // expiry
  const b = createInvitation(owner, { email: "late@team.test", role: "viewer", hours: 1 }, t0);
  expect(() => acceptInvitation(b.token, { name: "Late", password: "a-long-password-1" }, hours(2))).toThrow(/expired|not valid/);
  expect(listInvitations(hours(2)).find((i) => i.email === "late@team.test")?.status).toBe("expired");
  // revoke
  const c = createInvitation(owner, { email: "revoked@team.test", role: "viewer" }, t0);
  revokeInvitation(owner, listInvitations(t0).find((i) => i.email === "revoked@team.test")!.id, hours(1));
  expect(() => acceptInvitation(c.token, { name: "R", password: "a-long-password-1" }, hours(2))).toThrow(/not valid/);
  // no privilege escalation: the owner role cannot be invited, and the request cannot choose a different role
  expect(() => createInvitation(owner, { email: "boss@team.test", role: "owner" })).toThrow(/sales or viewer/);
  expect(() => createInvitation(owner, { email: "boss@team.test", role: "admin" })).toThrow();
  expect(() => db().prepare("INSERT INTO users(id,email,role,password_hash,created_at) VALUES('x','x@x.test','owner','h','now')").run()).toThrow(); // CHECK constraint
  // duplicates, bad email, max lifetime and unguessable lookups
  expect(() => createInvitation(owner, { email: "new.person@team.test", role: "sales" })).toThrow(/already exists/);
  expect(() => createInvitation(owner, { email: "not-an-email", role: "sales" })).toThrow(/valid email/);
  expect(() => createInvitation(owner, { email: "late@team.test", role: "sales" }, hours(2))).not.toThrow(); // old one expired
  const long = createInvitation(owner, { email: "long@team.test", role: "sales", hours: 100000 }, t0);
  expect(Date.parse(long.expiresAt) - t0.getTime()).toBeLessThanOrEqual(14 * 86_400_000);
  expect(inspectInvitation("a".repeat(43))).toBeNull();
  expect(inspectInvitation("short")).toBeNull();
  const tokens = new Set(Array.from({ length: 60 }, () => newToken(32)));
  expect(tokens.size).toBe(60);
});

test("two simultaneous accepts of one link create exactly one account", () => {
  const inv = createInvitation(owner, { email: "race@team.test", role: "sales" }, t0);
  const results = [1, 2].map(() => {
    try {
      return acceptInvitation(inv.token, { name: "Racer", password: "a-long-password-1" }, hours(1));
    } catch {
      return null;
    }
  });
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(listUsers().filter((u) => u.email === "race@team.test")).toHaveLength(1);
});

test("sessions: login, identical failure for unknown email, wrong password and disabled user; expiry, logout, reset, role change", () => {
  const p = person("sales", "sess@team.test");
  const at = login("sess@team.test", "a-long-password-1", {}, t0);
  const info = lookupSession(p.token)!;
  expect(info.user.email).toBe("sess@team.test");
  expect(db().prepare("SELECT id FROM sessions WHERE id=?").get(p.token)).toBeUndefined(); // only the hash is stored
  const msgs = [
    () => login("nobody@team.test", "a-long-password-1"),
    () => login("sess@team.test", "wrong-password-123"),
  ].map((f) => {
    try {
      f();
    } catch (e) {
      return (e as Error).message;
    }
    return "";
  });
  expect(msgs[0]).toBe(msgs[1]);
  expect(msgs[0]).toMatch(/not correct/);
  // expiry (12 h)
  expect(lookupSession(at.token, hours(11))).not.toBeNull();
  expect(lookupSession(at.token, hours(13))).toBeNull();
  // role is read fresh on every request
  setRole(owner, p.user.id, "viewer");
  expect(lookupSession(p.token)!.user.role).toBe("viewer");
  // disable ends sessions; the account cannot sign in until enabled
  setDisabled(owner, p.user.id, true);
  expect(lookupSession(p.token)).toBeNull();
  expect(() => login("sess@team.test", "a-long-password-1")).toThrow(/not correct/);
  setDisabled(owner, p.user.id, false);
  const again = login("sess@team.test", "a-long-password-1");
  expect(lookupSession(again.token)).not.toBeNull();
  logout(again.token);
  expect(lookupSession(again.token)).toBeNull();
  // password reset ends every session
  const third = login("sess@team.test", "a-long-password-1");
  resetPassword(owner, p.user.id, "another-long-password-2");
  expect(lookupSession(third.token)).toBeNull();
  expect(() => login("sess@team.test", "a-long-password-1")).toThrow();
  expect(() => login("sess@team.test", "another-long-password-2")).not.toThrow();
  expect(() => setRole(owner, p.user.id, "owner")).toThrow(/sales or viewer/);
});

// ---- authorization --------------------------------------------------------------------------------
test("role matrix", () => {
  const cases: [Role, string, string, boolean][] = [
    ["owner", "POST", "/api/studio/team", true],
    ["sales", "POST", "/api/studio/leads", true],
    ["sales", "GET", "/api/studio/dashboard", true],
    ["sales", "POST", "/api/studio/messages", true],
    ["sales", "GET", "/api/studio/team", false],
    ["sales", "POST", "/api/studio/team", false],
    ["sales", "GET", "/api/studio/integrations", false],
    ["sales", "POST", "/api/studio/integrations", false],
    ["sales", "GET", "/api/studio/backup", false],
    ["sales", "POST", "/api/studio/backup", false],
    ["sales", "POST", "/api/studio/suppression", false],
    ["sales", "GET", "/api/studio/messaging", false],
    ["sales", "GET", "/studio/settings", false],
    ["sales", "GET", "/studio/team", false],
    ["viewer", "GET", "/api/studio/dashboard", true],
    ["viewer", "GET", "/api/studio/leads", true],
    ["viewer", "GET", "/studio/leads", true],
    ["viewer", "POST", "/api/studio/leads", false],
    ["viewer", "POST", "/api/studio/messages", false],
    ["viewer", "POST", "/api/studio/inbox", false],
    ["viewer", "POST", "/api/studio/sequences", false],
    ["viewer", "POST", "/api/studio", false],
    ["viewer", "GET", "/api/studio", false],
    ["viewer", "GET", "/api/studio/backup", false],
    ["viewer", "GET", "/api/studio/team", false],
    ["viewer", "GET", "/api/studio/integrations", false],
    ["viewer", "DELETE", "/api/studio/leads", false],
    ["viewer", "GET", "/api/studio/me", true],
    ["viewer", "POST", "/api/studio/me", true],
  ];
  for (const [role, method, path, ok] of cases) expect(allowed(role, method, path), `${role} ${method} ${path}`).toBe(ok);
  // paid and destructive actions on the main route stay with the owner
  for (const op of ["apifyRun", "delete", "video"]) {
    expect(opAllowed("sales", op)).toBe(false);
    expect(opAllowed("owner", op)).toBe(true);
  }
  expect(opAllowed("sales", "note")).toBe(true);
});

const routes: Record<string, () => Promise<Record<string, (r: Request, c?: never) => Promise<Response>>>> = {
  "/api/studio": () => import("../app/api/studio/route"),
  "/api/studio/analytics": () => import("../app/api/studio/analytics/route"),
  "/api/studio/backup": () => import("../app/api/studio/backup/route"),
  "/api/studio/dashboard": () => import("../app/api/studio/dashboard/route"),
  "/api/studio/inbox": () => import("../app/api/studio/inbox/route"),
  "/api/studio/integrations": () => import("../app/api/studio/integrations/route"),
  "/api/studio/leads": () => import("../app/api/studio/leads/route"),
  "/api/studio/messages": () => import("../app/api/studio/messages/route"),
  "/api/studio/messaging": () => import("../app/api/studio/messaging/route"),
  "/api/studio/sequences": () => import("../app/api/studio/sequences/route"),
  "/api/studio/suppression": () => import("../app/api/studio/suppression/route"),
  "/api/studio/team": () => import("../app/api/studio/team/route"),
  "/api/studio/templates": () => import("../app/api/studio/templates/route"),
};
const ownerOnly = ["/api/studio/backup", "/api/studio/integrations", "/api/studio/messaging", "/api/studio/suppression", "/api/studio/team"];

test("every mutating studio route rejects the wrong role server-side (and anonymous callers)", async () => {
  const sales = person("sales");
  const viewer = person("viewer");
  let checked = 0;
  for (const [path, load] of Object.entries(routes)) {
    const mod = await load();
    for (const method of ["GET", "POST"] as const) {
      const handler = mod[method];
      if (!handler) continue;
      const anon = await handler(call(path, { method, body: method === "POST" ? {} : undefined }));
      expect(anon.status, `anonymous ${method} ${path}`).toBe(401);
      const asViewer = await handler(call(path, { method, headers: { cookie: viewer.cookie, "x-csrf-token": viewer.csrf }, body: method === "POST" ? {} : undefined }));
      const viewerOk = method === "GET" && allowed("viewer", "GET", path);
      if (!viewerOk) expect(asViewer.status, `viewer ${method} ${path}`).toBe(403);
      const asSales = await handler(call(path, { method, headers: { cookie: sales.cookie, "x-csrf-token": sales.csrf }, body: method === "POST" ? {} : undefined }));
      if (ownerOnly.includes(path)) expect(asSales.status, `sales ${method} ${path}`).toBe(403);
      else expect(asSales.status, `sales ${method} ${path}`).not.toBe(403);
      checked++;
    }
  }
  expect(checked).toBeGreaterThanOrEqual(20);
}, 60_000);

test("cookie sessions need the CSRF header on every change; the owner's Basic login still works", async () => {
  const sales = person("sales");
  const me = await import("../app/api/studio/me/route");
  const noCsrf = await me.POST(call("/api/studio/me", { method: "POST", headers: { cookie: sales.cookie }, body: { prefs: { theme: "dark" } } }));
  expect(noCsrf.status).toBe(403);
  const wrong = await me.POST(call("/api/studio/me", { method: "POST", headers: { cookie: sales.cookie, "x-csrf-token": "x".repeat(32) }, body: { prefs: { theme: "dark" } } }));
  expect(wrong.status).toBe(403);
  const ok = await me.POST(call("/api/studio/me", { method: "POST", headers: { cookie: sales.cookie, "x-csrf-token": sales.csrf }, body: { prefs: { theme: "dark", density: "compact" } } }));
  expect(ok.status).toBe(200);
  expect((await ok.json()).prefs).toEqual({ theme: "dark", density: "compact" });
  // another user's CSRF value does not work for this session
  const other = person("sales");
  expect((await me.POST(call("/api/studio/me", { method: "POST", headers: { cookie: sales.cookie, "x-csrf-token": other.csrf }, body: {} }))).status).toBe(403);
  // cross-site Origin is still refused by localPost for a valid session
  const evil = await me.POST(new Request(origin + "/api/studio/me", { method: "POST", headers: { host: "studio.test", origin: "http://evil.test", cookie: sales.cookie, "x-csrf-token": sales.csrf }, body: "{}" }));
  expect(evil.status).toBe(400);
  // owner: Basic credentials, no cookies needed, owner prefs stored separately
  const o = await me.GET(call("/api/studio/me", { headers: { authorization: basic } }));
  expect((await o.json()).role).toBe("owner");
  expect(principalOf(call("/api/studio", { headers: { authorization: "Basic " + Buffer.from("owner:wrong").toString("base64") } }))).toBeNull();
  // a forged role cannot be smuggled in
  expect(principalOf(call("/api/studio", { headers: { cookie: "studio_session=" + newToken(32), "x-studio-role": "owner" } }))).toBeNull();
});

test("proxy: teammate pages are public only for login and invitation, sessions pass, roles and CSRF apply", () => {
  const req = (path: string, init: ConstructorParameters<typeof NextRequest>[1] = {}) => new NextRequest(origin + path, init);
  const sales = person("sales");
  const viewer = person("viewer");
  expect(proxy(req("/studio/login")).status).toBe(200);
  expect(proxy(req("/studio/invite/" + newToken(32))).status).toBe(200);
  expect(proxy(req("/api/studio/invite")).status).toBe(200);
  expect(proxy(req("/api/studio/session", { method: "POST" })).status).toBe(200);
  expect(proxy(req("/api/v1/leads")).status).toBe(200); // the key is checked in the route
  expect(proxy(req("/studio.webmanifest")).status).toBe(200);
  expect(proxy(req("/studio")).status).toBe(401);
  expect(proxy(req("/studio/leads", { headers: { cookie: sales.cookie } })).status).toBe(200);
  expect(proxy(req("/studio/team", { headers: { cookie: sales.cookie } })).status).toBe(403);
  expect(proxy(req("/studio/leads", { headers: { cookie: viewer.cookie } })).status).toBe(200);
  expect(proxy(req("/api/studio/leads", { method: "POST", headers: { cookie: viewer.cookie, "x-csrf-token": viewer.csrf } })).status).toBe(403);
  expect(proxy(req("/api/studio/leads", { method: "POST", headers: { cookie: sales.cookie } })).status).toBe(403); // no CSRF header
  expect(proxy(req("/api/studio/leads", { method: "POST", headers: { cookie: sales.cookie, "x-csrf-token": sales.csrf } })).status).toBe(200);
  logout(sales.token);
  expect(proxy(req("/studio/leads", { headers: { cookie: sales.cookie } })).status).toBe(401);
  expect(proxy(req("/studio/team", { headers: { authorization: basic } })).status).toBe(200);
});

test("sign-in route sets HttpOnly SameSite=Strict cookies, locks out guessing and answers every failure alike", async () => {
  const { POST } = await import("../app/api/studio/session/route");
  const p = person("sales", "cookie@team.test");
  const ok = await POST(call("/api/studio/session", { method: "POST", headers: { "x-forwarded-for": "198.51.100.1" }, body: { op: "login", email: "cookie@team.test", password: "a-long-password-1" } }));
  expect(ok.status).toBe(200);
  const cookies = ok.headers.getSetCookie();
  expect(cookies.find((c) => c.startsWith("studio_session="))).toMatch(/HttpOnly.*SameSite=Strict|SameSite=Strict.*HttpOnly/);
  expect(cookies.find((c) => c.startsWith("studio_csrf="))).not.toMatch(/HttpOnly/);
  expect(JSON.stringify(await ok.json())).not.toMatch(/password|scrypt|hash/i);
  const bad = async (email: string, ip = "198.51.100.2") => POST(call("/api/studio/session", { method: "POST", headers: { "x-forwarded-for": ip }, body: { op: "login", email, password: "wrong-password-xx" } }));
  const a = await bad("cookie@team.test");
  const b = await bad("ghost@team.test");
  expect(a.status).toBe(401);
  expect(await a.text()).toBe(await b.text());
  for (let i = 0; i < 12; i++) await bad("cookie@team.test", "198.51.100." + (10 + i));
  expect((await bad("cookie@team.test", "198.51.100.99")).status).toBe(429); // per-email lockout across addresses
  void p;
  // logout clears cookies
  clearLimits();
  const out = await POST(call("/api/studio/session", { method: "POST", headers: { cookie: "studio_session=" + ok.headers.getSetCookie()[0].split(";")[0].split("=")[1] }, body: { op: "logout" } }));
  expect(out.headers.getSetCookie().every((c) => /Max-Age=0/.test(c))).toBe(true);
});

test("invitation accept route creates the account with the stored role and signs in; replay fails", async () => {
  const { POST, GET } = await import("../app/api/studio/invite/route");
  const inv = createInvitation(owner, { email: "route@team.test", role: "viewer" });
  expect((await GET(call("/api/studio/invite?token=" + inv.token))).status).toBe(200);
  expect((await GET(call("/api/studio/invite?token=" + "z".repeat(43)))).status).toBe(404);
  const res = await POST(call("/api/studio/invite", { method: "POST", body: { token: inv.token, name: "Route Person", password: "a-long-password-1", role: "owner" } }));
  expect(res.status).toBe(200);
  expect((await res.json()).role).toBe("viewer"); // the role in the request body is ignored
  expect(res.headers.getSetCookie().length).toBe(2);
  const again = await POST(call("/api/studio/invite", { method: "POST", body: { token: inv.token, name: "X", password: "a-long-password-1" } }));
  expect(again.status).toBe(400);
});

test("audit trail is append-only, attributes actions to people and holds no secrets", async () => {
  const p = person("sales");
  expect(() => db().prepare("UPDATE audit_log SET action='x'").run()).toThrow(/append-only/);
  expect(() => db().prepare("DELETE FROM audit_log").run()).toThrow(/append-only/);
  const t = await import("../app/api/studio/team/route");
  await t.POST(call("/api/studio/team", { method: "POST", headers: { authorization: basic }, body: { op: "disable", id: p.user.id } }));
  const rows = listAudit({ limit: 200 });
  expect(rows.some((r) => r.action === "user.disable" && r.actor_id === "owner")).toBe(true);
  expect(rows.some((r) => r.action === "api.post" && r.actor_name === "Owner")).toBe(true);
  expect(rows.some((r) => r.action === "login" && r.actor_id === p.user.id)).toBe(true);
  expect(listAudit({ actor: p.user.id }).every((r) => r.actor_id === p.user.id)).toBe(true);
  const all = JSON.stringify(db().prepare("SELECT * FROM audit_log").all());
  expect(all).not.toContain(p.token);
  expect(all).not.toContain("a-long-password-1");
  expect(all).not.toContain(password);
  audit(owner, "test", "t", "Bearer abcdefghijklmnop and " + password);
  expect(JSON.stringify(listAudit({ limit: 1 }))).not.toContain(password);
  const state = JSON.stringify(await (await t.GET(call("/api/studio/team", { headers: { authorization: basic } }))).json());
  expect(state).not.toMatch(/scrypt|password_hash|token_hash/);
});

// ---- webhooks -------------------------------------------------------------------------------------
test("webhook signatures: stable derived secret, tamper and replay detection", () => {
  const id = randomUUID();
  expect(secretFor(id, 1)).toBe(secretFor(id, 1));
  expect(secretFor(id, 1)).not.toBe(secretFor(id, 2));
  expect(secretFor(id, 1)).not.toBe(secretFor(randomUUID(), 1));
  const body = JSON.stringify({ id: "e1", type: "lead.won" });
  const header = sign(secretFor(id, 1), body, 1_000_000);
  expect(header).toMatch(/^t=1000000,v1=[a-f0-9]{64}$/);
  expect(verifySignature(secretFor(id, 1), header, body, 1_000_100)).toBe(true);
  expect(verifySignature(secretFor(id, 1), header, body + " ", 1_000_100)).toBe(false); // tampered body
  expect(verifySignature(secretFor(id, 2), header, body, 1_000_100)).toBe(false); // wrong secret
  expect(verifySignature(secretFor(id, 1), header, body, 1_000_000 + 301)).toBe(false); // replay outside tolerance
  expect(verifySignature(secretFor(id, 1), "garbage", body, 1_000_000)).toBe(false);
});

test("webhook destinations must be public https; credentials in the URL are refused", () => {
  expect(() => checkUrl("https://n8n.example.com/webhook/x")).not.toThrow();
  for (const bad of ["http://n8n.example.com/x", "https://localhost/x", "https://127.0.0.1/x", "https://10.0.0.5/x", "https://192.168.1.2/x", "https://169.254.169.254/latest", "https://[::1]/x", "https://printer.local/x", "https://user:pw@example.com/x", "ftp://example.com", "nonsense"])
    expect(() => checkUrl(bad), bad).toThrow();
  process.env.STUDIO_WEBHOOK_ALLOW_PRIVATE = "1";
  expect(() => checkUrl("http://127.0.0.1:5678/webhook")).not.toThrow();
  delete process.env.STUDIO_WEBHOOK_ALLOW_PRIVATE;
});

const sink = () => {
  const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
  let status = 200;
  const transport: Transport = async (r) => {
    calls.push(r);
    return { status };
  };
  return { calls, transport, set: (s: number) => (status = s) };
};

test("events: lead created, stage changed and won are queued with a minimal payload; delivery is signed", async () => {
  db().exec("DELETE FROM webhook_endpoints; DELETE FROM webhook_deliveries;");
  const ep = createEndpoint(owner, { url: "https://n8n.example.com/webhook/studio", events: [...EVENTS] }, t0);
  expect(ep.secret.startsWith("whsec_")).toBe(true);
  expect(JSON.stringify(db().prepare("SELECT * FROM webhook_endpoints").all())).not.toContain(ep.secret); // not stored
  const l = newLead("Event Business");
  const created = listDeliveries(10).filter((d) => d.type === "lead.created");
  expect(created).toHaveLength(1);
  const fresh = get(l.id);
  fresh.stage = "Qualified";
  save(fresh);
  save(get(l.id)); // no change, no event
  const won = get(l.id);
  won.stage = "Won";
  save(won);
  const types = listDeliveries(20).map((d) => d.type).sort();
  expect(types).toEqual(["lead.created", "lead.stage_changed", "lead.stage_changed", "lead.won"]);
  const payloads = db().prepare("SELECT payload FROM webhook_deliveries").all().map((r) => r.payload as string);
  for (const p of payloads) {
    expect(p).not.toMatch(/@hook|\+4478300000|token/); // no email, phone or pitch token
    expect(JSON.parse(p).data.leadId).toBe(l.id);
  }
  const s = sink();
  const r = await processDeliveries({ now: new Date(Date.now() + 60_000), transport: s.transport }); // events are stamped with the real clock
  expect(r.sent).toBe(4);
  const first = s.calls[0];
  expect(first.headers["X-Studio-Event"]).toBeTruthy();
  expect(first.headers["Content-Type"]).toBe("application/json");
  const t = Number(/t=(\d+)/.exec(first.headers["X-Studio-Signature"])![1]);
  expect(verifySignature(ep.secret, first.headers["X-Studio-Signature"], first.body, t)).toBe(true);
  expect(first.headers["X-Studio-Delivery"]).toBe(JSON.parse(first.body).id);
  expect(listDeliveries(10).every((d) => d.status === "success")).toBe(true);
});

test("a rolled-back change emits nothing, and a failing hook never blocks saving a lead", () => {
  db().exec("DELETE FROM webhook_deliveries;");
  db().exec("BEGIN");
  const l = newLead("Rollback Business");
  expect(l.id).toBeTruthy();
  db().exec("ROLLBACK");
  expect(listDeliveries(10)).toHaveLength(0);
  db().exec("DROP TABLE webhook_deliveries");
  expect(() => newLead("Still Saves")).not.toThrow();
  db().exec(`CREATE TABLE webhook_deliveries(
  id TEXT PRIMARY KEY,endpoint_id TEXT NOT NULL,event_id TEXT NOT NULL,type TEXT NOT NULL,payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,next_attempt_at TEXT NOT NULL,
  last_status INTEGER,last_error TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,delivered_at TEXT);
 CREATE INDEX IF NOT EXISTS webhook_deliveries_due ON webhook_deliveries(status,next_attempt_at);`);
});

test("reply events carry ids and classification, never the message text or address", () => {
  db().exec("DELETE FROM webhook_deliveries;");
  const l = newLead("Reply Business");
  db().exec("DELETE FROM webhook_deliveries;");
  const out = ingestInbound({ channel: "email", source: "manual", text: "Yes please call me about secret-pricing-123", leadId: l.id, from: "someone@example.test" }, t0);
  expect(out.status).toBe("stored");
  const rows = db().prepare("SELECT type,payload FROM webhook_deliveries").all() as { type: string; payload: string }[];
  expect(rows.map((r) => r.type)).toEqual(["reply.received"]);
  expect(rows[0].payload).not.toContain("secret-pricing");
  expect(rows[0].payload).not.toContain("someone@example.test");
  expect(JSON.parse(rows[0].payload).data).toMatchObject({ leadId: l.id, channel: "email" });
});

test("retries back off on the documented schedule, then the delivery is dead and can be retried by hand", async () => {
  db().exec("DELETE FROM webhook_endpoints; DELETE FROM webhook_deliveries;");
  const ep = createEndpoint(owner, { url: "https://hooks.example.com/in", events: ["reply.received"] }, t0);
  emit(db(), "reply.received", { leadId: "L1" }, t0);
  const s = sink();
  s.set(500);
  let now = t0;
  expect((await processDeliveries({ now, transport: s.transport })).retried).toBe(1);
  expect(await processDeliveries({ now, transport: s.transport })).toEqual({ sent: 0, failed: 0, retried: 0 }); // not due yet
  for (let i = 0; i < RETRY_SECONDS.length - 1; i++) {
    now = new Date(now.getTime() + RETRY_SECONDS[i] * 1000);
    expect((await processDeliveries({ now: new Date(now.getTime() - 1000), transport: s.transport })).retried).toBe(0); // one second early
    expect((await processDeliveries({ now, transport: s.transport })).retried).toBe(1);
  }
  now = new Date(now.getTime() + RETRY_SECONDS[RETRY_SECONDS.length - 1] * 1000);
  expect((await processDeliveries({ now, transport: s.transport })).failed).toBe(1);
  expect(s.calls).toHaveLength(MAX_ATTEMPTS);
  expect(new Set(s.calls.map((c) => c.headers["X-Studio-Delivery"])).size).toBe(1); // same event id on every retry
  expect(s.calls.map((c) => c.headers["X-Studio-Attempt"])).toEqual(["1", "2", "3", "4", "5", "6"]);
  const dead = listDeliveries(5)[0];
  expect(dead).toMatchObject({ status: "dead", attempts: MAX_ATTEMPTS, lastStatus: 500 });
  s.set(200);
  retryDelivery(owner, dead.id, now);
  expect((await processDeliveries({ now, transport: s.transport })).sent).toBe(1);
  expect(() => retryDelivery(owner, dead.id)).toThrow(/Only failed/);
  void ep;
});

test("transport errors are recorded without secrets; switched-off endpoints do not receive events; rotate, update, delete, test", async () => {
  db().exec("DELETE FROM webhook_endpoints; DELETE FROM webhook_deliveries;");
  const ep = createEndpoint(owner, { url: "https://hooks.example.com/in", events: ["lead.won"] }, t0);
  emit(db(), "lead.created", {}, t0); // not subscribed
  expect(listDeliveries(5)).toHaveLength(0);
  emit(db(), "lead.won", { leadId: "L" }, t0);
  const boom: Transport = async () => {
    throw Error("connect ECONNREFUSED with " + password);
  };
  await processDeliveries({ now: t0, transport: boom });
  const d = listDeliveries(5)[0];
  expect(d.lastError).toContain("ECONNREFUSED");
  expect(d.lastError).not.toContain(password);
  updateEndpoint(owner, ep.id, { active: false });
  emit(db(), "lead.won", { leadId: "M" }, t0);
  expect(listDeliveries(5)).toHaveLength(1); // nothing queued while off
  expect((await processDeliveries({ now: hours(1), transport: sink().transport })).failed).toBe(1); // the old one dies, never sent to a disabled endpoint
  updateEndpoint(owner, ep.id, { active: true });
  const rot = rotateSecret(owner, ep.id);
  expect(rot.secret).not.toBe(ep.secret);
  sendTest(db(), ep.id, t0);
  const s = sink();
  await processDeliveries({ now: hours(2), transport: s.transport });
  const call = s.calls.find((c) => c.headers["X-Studio-Event"] === "test")!;
  const t = Number(/t=(\d+)/.exec(call.headers["X-Studio-Signature"])![1]);
  expect(verifySignature(rot.secret, call.headers["X-Studio-Signature"], call.body, t)).toBe(true);
  expect(verifySignature(ep.secret, call.headers["X-Studio-Signature"], call.body, t)).toBe(false); // old secret is dead
  expect(() => updateEndpoint(owner, ep.id, { url: "http://insecure.example.com" })).toThrow();
  expect(() => createEndpoint(owner, { url: "https://x.example.com", events: [] })).toThrow(/at least one event/);
  deleteEndpoint(owner, ep.id);
  expect(() => deleteEndpoint(owner, ep.id)).toThrow();
  expect(listDeliveries(10).filter((x) => x.endpointId === ep.id)).toHaveLength(0);
});

// ---- API keys -------------------------------------------------------------------------------------
test("API keys: shown once, stored hashed, scoped, revocable, expiring", async () => {
  db().exec("DELETE FROM webhook_endpoints; DELETE FROM webhook_deliveries;");
  const l = newLead("API Business");
  const k = createKey(owner, { name: "n8n read", scopes: ["leads:read"] }, t0);
  expect(k.key).toMatch(/^dvk_[a-f0-9]{12}_[A-Za-z0-9_-]{43}$/);
  const dump = JSON.stringify(db().prepare("SELECT * FROM api_keys").all());
  expect(dump).not.toContain(k.key.split("_")[2]); // secret half is not stored
  expect(JSON.stringify(listKeys())).not.toContain(k.key.split("_")[2]);
  const bearer = (key: string) => call("/api/v1/leads", { headers: { authorization: "Bearer " + key } });
  const leads = await import("../app/api/v1/leads/route");
  const one = await import("../app/api/v1/leads/[id]/route");
  const messages = await import("../app/api/v1/messages/route");
  const me = await import("../app/api/v1/me/route");
  expect((await leads.GET(call("/api/v1/leads"))).status).toBe(401);
  expect((await leads.GET(bearer("dvk_" + "0".repeat(12) + "_" + "a".repeat(43)))).status).toBe(401);
  expect((await leads.GET(bearer(k.key.slice(0, -2) + "zz"))).status).toBe(401);
  const res = await leads.GET(bearer(k.key));
  expect(res.status).toBe(200);
  const body = await res.json();
  const mine = body.data.find((x: { id: string }) => x.id === l.id);
  expect(mine).toMatchObject({ name: "API Business", stage: "New" });
  expect(mine.email).toBeUndefined(); // no contacts without the contacts scope
  expect(mine.phone).toBeUndefined();
  expect(JSON.stringify(body)).not.toContain(l.share?.token ?? "no-token");
  expect(Object.keys(mine).sort()).toEqual(["city", "createdAt", "id", "industry", "name", "score", "source", "stage", "state", "suppressed", "tags", "updatedAt"]);
  // scope enforcement
  expect((await messages.GET(call("/api/v1/messages", { headers: { authorization: "Bearer " + k.key } }))).status).toBe(403);
  const wide = createKey(owner, { name: "all", scopes: ["leads:read", "leads:contacts", "messages:read"] }, t0);
  const full = await (await leads.GET(bearer(wide.key))).json();
  expect(full.data.find((x: { id: string }) => x.id === l.id).email).toContain("@hook");
  const detail = await one.GET(call("/api/v1/leads/" + l.id, { headers: { authorization: "Bearer " + wide.key } }), { params: Promise.resolve({ id: l.id }) });
  expect((await detail.json()).data.name).toBe("API Business");
  expect((await one.GET(call("/api/v1/leads/x", { headers: { authorization: "Bearer " + wide.key } }), { params: Promise.resolve({ id: randomUUID() }) })).status).toBe(404);
  const msgs = await messages.GET(call("/api/v1/messages", { headers: { authorization: "Bearer " + wide.key } }));
  expect(msgs.status).toBe(200);
  expect(JSON.stringify(await msgs.json())).not.toMatch(/"body"|"subject"|recipient/);
  expect((await (await me.GET(call("/api/v1/me", { headers: { authorization: "Bearer " + wide.key } }))).json()).scopes).toContain("messages:read");
  // read-only: no write handlers exist, and the guard refuses other methods
  expect("POST" in leads || "PUT" in leads || "DELETE" in leads).toBe(false);
  const { guard } = await import("../lib/studio/platform/v1");
  expect("res" in guard(call("/api/v1/leads", { method: "POST", headers: { authorization: "Bearer " + wide.key } }))).toBe(true);
  // pagination
  for (let i = 0; i < 3; i++) newLead();
  const page = await (await leads.GET(call("/api/v1/leads?limit=2", { headers: { authorization: "Bearer " + wide.key } }))).json();
  expect(page.data).toHaveLength(2);
  const next = await (await leads.GET(call("/api/v1/leads?limit=2&cursor=" + page.nextCursor, { headers: { authorization: "Bearer " + wide.key } }))).json();
  expect(next.data[0].id).not.toBe(page.data[0].id);
  // revoke and expiry are immediate
  revokeKey(owner, k.id, t0);
  expect(authKey(bearer(k.key), "leads:read").ok).toBe(false);
  expect(() => revokeKey(owner, k.id)).toThrow();
  const short = createKey(owner, { name: "short", scopes: ["leads:read"], days: 1 }, t0);
  expect(authKey(bearer(short.key), "leads:read", hours(23)).ok).toBe(true);
  expect(authKey(bearer(short.key), "leads:read", hours(25)).ok).toBe(false);
  expect(() => createKey(owner, { name: "", scopes: ["leads:read"] })).toThrow();
  expect(() => createKey(owner, { name: "x", scopes: [] })).toThrow(/at least one scope/);
  expect(() => createKey(owner, { name: "x", scopes: ["leads:contacts"] })).toThrow(/needs leads:read/);
  expect(() => createKey(owner, { name: "x", scopes: ["admin"] })).toThrow();
  // never recorded in the audit trail
  expect(JSON.stringify(db().prepare("SELECT * FROM audit_log").all())).not.toContain(wide.key.split("_")[2]);
});

test("API is rate limited per key", async () => {
  const k = createKey(owner, { name: "burst", scopes: ["leads:read"] });
  const leads = await import("../app/api/v1/leads/route");
  let last = 200;
  for (let i = 0; i < 125; i++) last = (await leads.GET(call("/api/v1/leads?limit=1", { headers: { authorization: "Bearer " + k.key, "x-forwarded-for": "198.51.100.50" } }))).status;
  expect(last).toBe(429);
});

test("the integrations route is owner only and never returns secrets in its state", async () => {
  const { GET, POST } = await import("../app/api/studio/integrations/route");
  const make = (op: string, extra: object = {}) => POST(call("/api/studio/integrations", { method: "POST", headers: { authorization: basic }, body: { op, ...extra } }));
  const created = await (await make("key-create", { name: "ui key", scopes: ["leads:read"] })).json();
  expect(created.secret.value).toMatch(/^dvk_/);
  const state = JSON.stringify(await (await GET(call("/api/studio/integrations", { headers: { authorization: basic } }))).json());
  expect(state).not.toContain(created.secret.value.split("_")[2]);
  const hook = await (await make("hook-create", { url: "https://hooks.example.com/ui", events: ["lead.won"] })).json();
  expect(hook.secret.value).toMatch(/^whsec_/);
  expect(JSON.stringify(await (await GET(call("/api/studio/integrations", { headers: { authorization: basic } }))).json())).not.toContain(hook.secret.value);
  expect((await make("nope")).status).toBe(400);
});

// ---- off-site backup ------------------------------------------------------------------------------
const memory = (): ObjectStore & { files: Map<string, Buffer> } => {
  const files = new Map<string, Buffer>();
  return { kind: "memory", files, async put(n, d) { files.set(n, d); }, async get(n) { const f = files.get(n); if (!f) throw Error("missing"); return f; } };
};

test("off-site backup uploads, reads it back, compares hashes and passes a restore drill", async () => {
  newLead("Backup Business");
  const store = memory();
  const run = await runOffsite({ store, now: t0 });
  expect(run.ok).toBe(true);
  expect(run.detail).toMatch(/\d+ leads, schema \d+/);
  const row = db().prepare("SELECT * FROM backup_runs ORDER BY id DESC LIMIT 1").get() as { status: string; verified: number; sha256: string; name: string };
  expect(row).toMatchObject({ status: "ok", verified: 1 });
  expect(store.files.get(row.name)!.length).toBeGreaterThan(1000);
  expect(readdirSync(dir).filter((f) => f.includes(".tmp."))).toEqual([]); // scratch files are cleaned up
  // a store that returns different bytes fails loudly
  const lying: ObjectStore = { kind: "lying", async put() {}, async get() { return Buffer.from("not a database"); } };
  const bad = await runOffsite({ store: lying, now: hours(1) });
  expect(bad.ok).toBe(false);
  expect(bad.detail).toMatch(/does not match/);
  // a store that corrupts the copy consistently is caught by the drill, not just the hash
  const corrupt: ObjectStore & { data?: Buffer } = { kind: "corrupt", async put(_n, d) { this.data = Buffer.from(d.subarray(0, 4096)); }, async get() { return this.data!; } };
  expect((await runOffsite({ store: corrupt, now: hours(2) })).ok).toBe(false);
  // a failing store is recorded, never throws
  const down: ObjectStore = { kind: "down", async put() { throw Error("503 from " + password); }, async get() { return Buffer.alloc(0); } };
  const failed = await runOffsite({ store: down, now: hours(3) });
  expect(failed.ok).toBe(false);
  expect(failed.detail).not.toContain(password);
  expect(db().prepare("SELECT COUNT(*) n FROM backup_runs WHERE status!='ok'").get()).toMatchObject({ n: 3 });
});

test("local folder store and settings validation", async () => {
  const target = join(dir, "offsite-target");
  const store = new LocalDirStore(target);
  const run = await runOffsite({ store, now: t0 });
  expect(run.ok).toBe(true);
  expect(existsSync(join(target, run.name))).toBe(true);
  await expect(store.put("../escape.sqlite", Buffer.from("x"))).rejects.toThrow();
  expect(() => saveOffsite(owner, { kind: "local", path: "relative/path" })).toThrow(/absolute/);
  expect(() => saveOffsite(owner, { kind: "local", path: join(process.cwd(), dir, "backups") })).toThrow(/outside/);
  expect(() => saveOffsite(owner, { kind: "s3", endpoint: "http://insecure.test", bucket: "bkt-1" })).toThrow(/https/);
  expect(() => saveOffsite(owner, { kind: "s3", endpoint: "https://s3.test", bucket: "A" })).toThrow(/bucket/);
  expect(getOffsite()).toEqual(defaultOffsite);
  saveOffsite(owner, { kind: "local", path: join(process.cwd(), target), intervalHours: 6 });
  expect(getOffsite()).toMatchObject({ kind: "local", intervalHours: 6 });
});

test("schedule: due when on and the last success is older than the interval; a failure retries after an hour", async () => {
  db().exec("DELETE FROM backup_runs");
  saveOffsite(owner, { kind: "off" });
  expect(offsiteDue(t0)).toBe(false);
  saveOffsite(owner, { kind: "local", path: join(process.cwd(), dir, "sched"), intervalHours: 24 });
  expect(offsiteDue(t0)).toBe(true); // never ran
  await runOffsite({ store: memory(), now: t0 });
  expect(offsiteDue(hours(23))).toBe(false);
  expect(offsiteDue(hours(24))).toBe(true);
  db().exec("DELETE FROM backup_runs");
  await runOffsite({ store: { kind: "down", async put() { throw Error("down"); }, async get() { return Buffer.alloc(0); } }, now: t0 });
  expect(offsiteDue(new Date(t0.getTime() + 30 * 60_000))).toBe(false);
  expect(offsiteDue(hours(1))).toBe(true);
  saveOffsite(owner, { kind: "off" });
});

test("S3 store signs requests with SigV4 and round-trips through an injected fetch (nothing real is contacted)", async () => {
  const objects = new Map<string, Buffer>();
  const seen: { url: string; auth: string; sha: string; date: string; method: string }[] = [];
  const fake = (async (input: URL | string, init?: RequestInit) => {
    const url = String(input);
    const h = init!.headers as Record<string, string>;
    seen.push({ url, auth: h.Authorization, sha: h["x-amz-content-sha256"], date: h["x-amz-date"], method: String(init!.method) });
    if (init!.method === "PUT") {
      objects.set(url, Buffer.from(init!.body as Uint8Array));
      return new Response(null, { status: 200 });
    }
    const o = objects.get(url);
    return o ? new Response(new Uint8Array(o), { status: 200 }) : new Response("no", { status: 404 });
  }) as unknown as typeof fetch;
  const store = new S3Store({ endpoint: "https://s3.example.test", bucket: "studio-backups", region: "eu-west-1", prefix: "prod/" }, { id: "AKIDEXAMPLE", secret: "secret-example-key" }, fake, () => t0);
  await store.put("studio-manual-1.sqlite", Buffer.from("hello backup"));
  expect((await store.get("studio-manual-1.sqlite")).toString()).toBe("hello backup");
  expect(seen[0].url).toBe("https://s3.example.test/studio-backups/prod/studio-manual-1.sqlite");
  expect(seen[0].date).toBe("20260610T120000Z");
  expect(seen[0].auth).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20260610\/eu-west-1\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$/);
  expect(seen[0].auth).not.toContain("secret-example-key");
  expect(seen[0].sha).toMatch(/^[a-f0-9]{64}$/);
  expect(seen[0].auth).not.toBe(seen[1].auth); // GET and PUT sign differently
  await expect(new S3Store({ endpoint: "https://s3.example.test", bucket: "b", region: "r", prefix: "" }, { id: "a", secret: "b" }, fake, () => t0).get("absent")).rejects.toThrow(/HTTP 404/);
});

// ---- misc -----------------------------------------------------------------------------------------
test("source audit: no route leaks hashes, new routes are listed, the PWA files carry no data", () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
  const src = walk("lib/studio/team").concat(walk("lib/studio/platform"), walk("app/api/studio/team"), walk("app/api/studio/integrations"))
    .map((f) => readFileSync(f, "utf8")).join("\n");
  expect(src).not.toMatch(/console\.(log|info|debug)/);
  const manifest = JSON.parse(readFileSync("public/studio.webmanifest", "utf8"));
  expect(manifest).toMatchObject({ display: "standalone", start_url: "/studio/today", scope: "/studio" });
  expect(manifest.icons.length).toBeGreaterThanOrEqual(2);
  for (const i of manifest.icons) expect(existsSync("public" + i.src)).toBe(true);
  const sw = readFileSync("public/studio-sw.js", "utf8");
  expect(sw).not.toMatch(/\/api\//); // API responses and lead data are never cached
  writeFileSync(join(dir, ".keep"), "");
  mkdirSync(join(dir, "x"), { recursive: true });
});
