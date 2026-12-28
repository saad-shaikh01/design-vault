import { test, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { NextRequest } from "next/server";
import { closeDb } from "../lib/studio/store";
import { clearLimits, clientKey, hit, limits, peek, surface } from "../lib/studio/security/limit";
import { redact } from "../lib/studio/security/redact";
import { securityHeaders } from "../lib/studio/security/headers";
import { localPost, limited } from "../lib/studio/http";
import { fail } from "../lib/studio/api/common";
import { createBackup, listBackups } from "../lib/studio/backup/backup";
import { pruneBackups } from "../lib/studio/backup/prune";
import { proxy } from "../proxy";
import { GET as health } from "../app/api/health/route";
import { POST as resendHook } from "../app/api/studio/webhooks/resend/route";

const dir = "exports/studio-p9-test-" + randomUUID();
const password = "test-password-" + "x".repeat(20);
const auth = (p = password) => "Basic " + Buffer.from("owner:" + p).toString("base64");
const req = (path: string, init: ConstructorParameters<typeof NextRequest>[1] = {}) =>
  new NextRequest("http://studio.test" + path, init);
const post = (headers: Record<string, string>) =>
  new Request("http://studio.test/api/studio", { method: "POST", headers });

beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  process.env.STUDIO_PASSWORD = password;
});
afterAll(() => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.STUDIO_PASSWORD;
});
beforeEach(() => {
  clearLimits();
  delete process.env.STUDIO_TRUST_PROXY;
  delete process.env.STUDIO_HTTPS;
  delete process.env.STUDIO_ORIGIN;
});

test("rate limiter counts per window, resets, and peek does not count", () => {
  expect(hit("k", 2, 1000, 0).ok).toBe(true);
  expect(hit("k", 2, 1000, 10).ok).toBe(true);
  const third = hit("k", 2, 1000, 20);
  expect(third.ok).toBe(false);
  expect(third.retryAfter).toBe(1);
  expect(hit("other", 2, 1000, 20).ok).toBe(true);
  expect(hit("k", 2, 1000, 1001).ok).toBe(true); // new window
  expect(peek("p", 1, 0).ok).toBe(true);
  hit("p", 1, 1000, 0);
  expect(peek("p", 1, 5).ok).toBe(false);
  expect(peek("p", 1, 5000).ok).toBe(true);
});

test("client address is only taken from X-Forwarded-For when the proxy is trusted", () => {
  const r = new Request("http://x", { headers: { "x-forwarded-for": "6.6.6.6, 203.0.113.9" } });
  expect(clientKey(r, {})).toBe("shared");
  expect(clientKey(r, { STUDIO_TRUST_PROXY: "1" })).toBe("203.0.113.9"); // the entry the proxy appended, not the spoofable first one
  expect(clientKey(new Request("http://x", { headers: { "x-forwarded-for": "evil value" } }), { STUDIO_TRUST_PROXY: "1" })).toBe("unknown");
  expect(clientKey(new Request("http://x"), { STUDIO_TRUST_PROXY: "1" })).toBe("unknown");
});

test("public surfaces are identified and limits are tunable", () => {
  expect(surface("/u/" + "a".repeat(48))).toBe("unsubscribe");
  expect(surface("/p/" + "a".repeat(48) + "/art")).toBe("pitch");
  expect(surface("/api/studio/webhooks/resend")).toBe("webhook");
  expect(surface("/studio")).toBeUndefined();
  expect(limits({ STUDIO_RATE_UNSUBSCRIBE: "3" }).unsubscribe.max).toBe(3);
  expect(limits({ STUDIO_RATE_UNSUBSCRIBE: "nope" }).unsubscribe.max).toBe(30);
});

test("/u and /p are rate limited with Retry-After and still serve inside the limit", () => {
  process.env.STUDIO_TRUST_PROXY = "1";
  const path = "/u/" + "a".repeat(48);
  const h = { "x-forwarded-for": "198.51.100.7" };
  const max = limits().unsubscribe.max;
  for (let i = 0; i < max; i++) {
    const res = proxy(req(path, { headers: h }));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBe("1");
  }
  const blocked = proxy(req(path, { headers: h }));
  expect(blocked.status).toBe(429);
  expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  // another address is unaffected, and pitch pages use their own bucket
  expect(proxy(req(path, { headers: { "x-forwarded-for": "198.51.100.8" } })).status).toBe(200);
  expect(proxy(req("/p/" + "b".repeat(48), { headers: h })).status).toBe(200);
});

test("webhooks stay public (signature is the credential) but are rate limited", () => {
  const path = "/api/studio/webhooks/whatsapp";
  expect(proxy(req(path, { method: "POST" })).headers.get("x-middleware-next")).toBe("1");
  for (let i = 0; i < limits().webhook.max; i++) proxy(req(path, { method: "POST" }));
  expect(proxy(req(path, { method: "POST" })).status).toBe(429);
});

test("health endpoint is public and reveals no data", async () => {
  const gate = proxy(req("/api/health"));
  expect(gate.headers.get("x-middleware-next")).toBe("1");
  const res = health();
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(Object.keys(body).sort()).toEqual(["schema", "status", "worker"]);
  expect(body.status).toBe("ok");
  expect(JSON.stringify(body)).not.toContain(dir);
});

test("operator routes need credentials; failed guesses lock the address out", () => {
  expect(proxy(req("/api/studio")).status).toBe(401);
  expect(proxy(req("/studio")).headers.get("www-authenticate")).toContain("Basic");
  expect(proxy(req("/api/studio", { headers: { authorization: auth() } })).headers.get("x-middleware-next")).toBe("1");
  const max = limits().authFail.max;
  for (let i = 0; i < max; i++) expect(proxy(req("/api/studio", { headers: { authorization: auth("wrong-" + i) } })).status).toBe(401);
  // even the right password is refused during the lockout, so guessing cannot be confirmed
  const locked = proxy(req("/api/studio", { headers: { authorization: auth() } }));
  expect(locked.status).toBe(429);
  expect(locked.headers.get("retry-after")).toBeTruthy();
});

test("a bare first request (browser asking for the prompt) is not counted as a failure", () => {
  for (let i = 0; i < limits().authFail.max + 5; i++) expect(proxy(req("/studio")).status).toBe(401);
  expect(proxy(req("/studio", { headers: { authorization: auth() } })).status).toBe(200);
});

test("weak or missing password refuses to serve operator pages", () => {
  process.env.STUDIO_PASSWORD = "short";
  expect(proxy(req("/studio")).status).toBe(503);
  process.env.STUDIO_PASSWORD = password;
});

test("every response carries security headers; HSTS only over https", () => {
  const res = proxy(req("/studio", { headers: { authorization: auth() } }));
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("x-frame-options")).toBe("SAMEORIGIN");
  expect(res.headers.get("referrer-policy")).toBe("same-origin");
  expect(res.headers.get("permissions-policy")).toContain("camera=()");
  expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'self'");
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  expect(res.headers.get("strict-transport-security")).toBeNull();
  const r = new Request("http://x", { headers: { "x-forwarded-proto": "https" } });
  expect(securityHeaders("/studio", r, { STUDIO_HTTPS: "1" })["Strict-Transport-Security"]).toContain("max-age=");
  expect(securityHeaders("/studio", r, { STUDIO_TRUST_PROXY: "1" })["Strict-Transport-Security"]).toBeTruthy();
  expect(securityHeaders("/studio", r, {})["Strict-Transport-Security"]).toBeUndefined();
  // public pages are noindex and keep the route's own stricter CSP (not overwritten here)
  const pub = securityHeaders("/p/" + "a".repeat(48), r, {});
  expect(pub["X-Robots-Tag"]).toContain("noindex");
  expect(pub["Content-Security-Policy"]).toBeUndefined();
});

test("CSRF: owner mutations need a same-origin Origin header", () => {
  const ok = { origin: "http://studio.test", host: "studio.test" };
  expect(() => localPost(post(ok))).not.toThrow();
  expect(() => localPost(post({ host: "studio.test" }))).toThrow("Origin mismatch"); // no Origin
  expect(() => localPost(post({ origin: "http://evil.test", host: "studio.test" }))).toThrow("Origin mismatch");
  expect(() => localPost(post({ origin: "null", host: "studio.test" }))).toThrow("Origin mismatch");
  expect(() => localPost(post({ ...ok, "sec-fetch-site": "cross-site" }))).toThrow("Origin mismatch");
  expect(() => localPost(post({ ...ok, "sec-fetch-site": "same-site" }))).toThrow("Origin mismatch");
  expect(() => localPost(post({ ...ok, "sec-fetch-site": "same-origin" }))).not.toThrow();
  // behind a proxy that rewrites Host, the configured public address is accepted, nothing else
  const proxied = { origin: "https://studio.example.com", host: "127.0.0.1:3000" };
  expect(() => localPost(post(proxied), {})).toThrow("Origin mismatch");
  expect(() => localPost(post(proxied), { STUDIO_ORIGIN: "https://studio.example.com" })).not.toThrow();
  expect(() => localPost(post({ origin: "https://evil.example.com", host: "127.0.0.1:3000" }), { STUDIO_ORIGIN: "https://studio.example.com" })).toThrow("Origin mismatch");
});

test("request bodies are capped even when chunked or without Content-Length", async () => {
  const big = new Request("http://x", { method: "POST", body: "a".repeat(2000) });
  await expect(limited(big, 1000)).rejects.toThrow("Request too large");
  const small = new Request("http://x", { method: "POST", body: "hello" });
  expect(await (await limited(small, 1000)).text()).toBe("hello");
});

test("oversized webhook bodies are refused before the signature is read", async () => {
  const res = await resendHook(new Request("http://studio.test/api/studio/webhooks/resend", { method: "POST", body: "x".repeat(2_000_000) }));
  expect(res.status).toBe(413);
});

test("secrets and credentials are redacted from logs and error messages", () => {
  const env = { STUDIO_PASSWORD: "super-secret-password-123", RESEND_API_KEY: "re_abcdef123456", PATH: "/usr/bin" };
  const msg = `failed for ${env.STUDIO_PASSWORD} with ${env.RESEND_API_KEY} Authorization: Basic b3duZXI6c2VjcmV0cGFzcw== https://x.test/a?key=AIzaSyAbc&b=1 /u/${"a1".repeat(24)}`;
  const out = redact(msg, env);
  for (const secret of [env.STUDIO_PASSWORD, env.RESEND_API_KEY, "b3duZXI6c2VjcmV0cGFzcw==", "AIzaSyAbc", "a1".repeat(24)]) expect(out).not.toContain(secret);
  expect(out).toContain("b=1");
  expect(redact(new Error("boom"), env)).toBe("boom");
});

test("API error responses redact secrets and hide internals", async () => {
  process.env.PAGESPEED_KEY = "ps-key-123456";
  const leaked = await (await fail(new Error("call to https://x.test/?key=ps-key-123456 failed"))).json();
  expect(leaked.error).not.toContain("ps-key-123456");
  const internal = await (await fail(new Error("SQLITE_CONSTRAINT at /srv/studio.sqlite"))).json();
  expect(internal.error).toContain("Operation unavailable");
  delete process.env.PAGESPEED_KEY;
});

test("scheduled backup pruning keeps the newest N manual backups and verifies bad input", () => {
  const stamps = [1, 2, 3, 4].map((i) => new Date(`2026-06-0${i}T03:00:00Z`));
  for (const t of stamps) createBackup(t);
  const before = listBackups().filter((b) => b.kind === "manual").length;
  expect(before).toBeGreaterThanOrEqual(4);
  const removed = pruneBackups(2);
  expect(removed.length).toBe(before - 2);
  expect(listBackups().filter((b) => b.kind === "manual")).toHaveLength(2);
  expect(() => pruneBackups(0)).toThrow();
});

// ---- static audit of the route tree -------------------------------------------------------------
const root = process.cwd();
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const routes = walk(join(root, "app")).filter((f) => /[\\/]route\.ts$/.test(f));
const rel = (f: string) => relative(root, f).replace(/\\/g, "/");
const PUBLIC_MUTATING = new Set([
  "app/u/[token]/route.ts", // token is the credential; POST only unsubscribes
  "app/p/[token]/[[...part]]/route.ts", // token is the credential; guarded by localPost + STUDIO_PASSWORD
  "app/api/studio/webhooks/resend/route.ts", // HMAC signature
  "app/api/studio/webhooks/whatsapp/route.ts", // HMAC signature
  "app/api/studio/invite/route.ts", // P18: the invitation token is the credential (single use, expiring, hashed)
  // integration: reviewed in tests/studio-public-routes.test.ts (token credential, own limiter, same-origin check inside lib)
  "app/q/[token]/[[...part]]/route.ts", // P14 proposal: accept / decline
  "app/portal/[token]/[[...part]]/route.ts", // P15 client portal: brief, upload, approval, revision
]);

test("every mutating route is owner-only with a CSRF check, or on the reviewed public list", () => {
  expect(routes.length).toBeGreaterThan(10);
  for (const f of routes) {
    const src = readFileSync(f, "utf8");
    const mutates = /export\s+(async\s+)?function\s+(POST|PUT|PATCH|DELETE)\b/.test(src) || /export\s+const\s+(POST|PUT|PATCH|DELETE)\b/.test(src);
    if (!mutates) continue;
    if (PUBLIC_MUTATING.has(rel(f))) continue;
    expect(/localPost\(|ownerPost\(|ownerUpload\(/.test(src), rel(f) + " must call localPost/ownerPost").toBe(true);
    expect(/operator\(|ownerPost\(|ownerGet\(|ownerUpload\(/.test(src), rel(f) + " must check operator()").toBe(true);
  }
});

test("every non-public API route authenticates the owner", () => {
  for (const f of routes.filter((r) => /[\\/]api[\\/]/.test(r))) {
    const p = rel(f);
    // P18: /api/v1 is authenticated by hashed Bearer API keys (tested in studio-p18.test.ts); invite by single-use token
    if (p.startsWith("app/api/studio/webhooks/") || p.startsWith("app/api/v1/") || p === "app/api/studio/invite/route.ts" || p === "app/api/health/route.ts") continue;
    expect(/operator\(|ownerPost\(|ownerGet\(|ownerUpload\(|ownerDownload\(/.test(readFileSync(f, "utf8")), p + " must check operator()").toBe(true);
  }
});

test("no route sets cookies, so there are no cookie flags to get wrong (P18: only sign-in and invitation do, via one helper with fixed flags)", () => {
  // P11: the optional pitch password sets one path-scoped cookie through a helper with fixed flags (checked below)
  const sessionRoutes = ["app/api/studio/session/route.ts", "app/api/studio/invite/route.ts", "app/p/[token]/[[...part]]/route.ts"];
  const pitchCookie = readFileSync(join(root, "lib/studio/pitch/access.ts"), "utf8");
  expect(pitchCookie).toMatch(/HttpOnly; SameSite=Strict/);
  expect(pitchCookie).toMatch(/Path=\/p\//);
  expect(pitchCookie).toMatch(/Secure/);
  const helper = readFileSync(join(root, "lib/studio/team/cookies.ts"), "utf8");
  expect(helper).toMatch(/HttpOnly/);
  expect(helper).toMatch(/SameSite=Strict/);
  expect(helper).toMatch(/Secure/);
  for (const f of [...routes, join(root, "proxy.ts")].filter((x) => !sessionRoutes.includes(rel(x)))) expect(/set-cookie|cookies\(\)|\.cookies\.set/i.test(readFileSync(f, "utf8")), rel(f)).toBe(false);
});

test("logging never prints environment values or raw request headers", () => {
  const files = [...walk(join(root, "lib/studio")), ...walk(join(root, "app")), ...walk(join(root, "scripts/studio"))].filter((f) => /\.tsx?$/.test(f));
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const line of src.split("\n").filter((l) => /console\.(log|error|warn|info)\(/.test(l)))
      expect(/process\.env|\.headers\b|authorization|password/i.test(line), rel(f) + ": " + line.trim()).toBe(false);
  }
});

// ---- deployment artefacts (static: nothing is built or deployed here) -------------------------------
const read = (p: string) => readFileSync(join(root, p), "utf8");
test("deployment files exist, use Node 24, run non-root and a healthcheck, and keep data on a volume", () => {
  const docker = read("Dockerfile");
  expect(docker).toMatch(/FROM node:24/);
  expect(docker).toMatch(/USER node/);
  expect(docker).toMatch(/HEALTHCHECK/);
  expect(docker).toMatch(/api\/health/);
  expect(docker).toMatch(/STUDIO_DIR=\/data/);
  const compose = read("docker-compose.yml");
  expect(compose).toMatch(/studio-data:\/data/);
  expect(compose).toMatch(/studio:worker/);
  expect(compose).toMatch(/127\.0\.0\.1:/); // the app port is not published on every interface
  expect(compose).not.toMatch(/STUDIO_PASSWORD:\s*\S+/); // comes from the env file, never inline
  const ignore = read(".dockerignore");
  for (const s of [".env", ".studio", "backups", "node_modules"]) expect(ignore).toContain(s);
});

test("deploy guide states Vercel is unsupported and covers HTTPS, backups, restore and health", () => {
  const doc = read("docs/studio-v3/DEPLOY.md");
  expect(doc).toMatch(/Vercel is not supported/i);
  for (const k of ["HTTPS", "STUDIO_TRUST_PROXY", "backup", "restore", "/api/health", "STUDIO_ORIGIN", "cron"]) expect(doc, k).toContain(k);
});

test(".env.example lists settings with placeholders only and no real-looking secrets", () => {
  const env = read(".env.example");
  expect(env).toMatch(/^STUDIO_PASSWORD=/m);
  for (const line of env.split("\n").filter((l) => /^[A-Z_]+=/.test(l))) {
    const [k, ...v] = line.split("=");
    const value = v.join("=").trim();
    if (/PASSWORD|PASS|SECRET|TOKEN|KEY/.test(k)) expect(value === "" || /^(change-me|example|your-|<)/i.test(value), k).toBe(true);
    expect(/AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9]{20,}|re_[A-Za-z0-9]{16,}|\bAKIA[0-9A-Z]{12,}/.test(value), k).toBe(false);
  }
});

test("no secrets are committed in tracked source", () => {
  const skip = /(^|[\\/])(node_modules|\.next|exports|test-results-studio|\.studio|templates|research|registry|public|\.claude)([\\/]|$)/;
  const pattern = /AIza[0-9A-Za-z_-]{35}|sk-[A-Za-z0-9]{32,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|xox[bp]-[0-9A-Za-z-]{20,}|\bAKIA[0-9A-Z]{16}\b/;
  const scan = (d: string) => {
    for (const f of walk(d)) {
      if (skip.test(relative(root, f)) || !/\.(ts|tsx|mjs|js|json|md|yml|yaml|env|example|sh)$|Dockerfile$/.test(f)) continue;
      if (statSync(f).size > 500_000) continue;
      expect(pattern.test(readFileSync(f, "utf8")), rel(f)).toBe(false);
    }
  };
  for (const d of ["app", "lib", "scripts", "docs", "tests"]) if (existsSync(join(root, d))) scan(join(root, d));
});
