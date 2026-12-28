import { NextResponse, type NextRequest } from "next/server";
import { principalOf } from "./lib/studio/auth";
import { allowed } from "./lib/studio/team/roles";
import { clientKey, hit, limits, peek, surface } from "./lib/studio/security/limit";
import { securityHeaders } from "./lib/studio/security/headers";

const done = (req: NextRequest, res: NextResponse) => {
  for (const [k, v] of Object.entries(securityHeaders(req.nextUrl.pathname, req)))
    if (!res.headers.has(k)) res.headers.set(k, v);
  return res;
};
const next = (req: NextRequest) => done(req, NextResponse.next());
const text = (req: NextRequest, body: string, status: number, headers: Record<string, string> = {}) =>
  done(req, new NextResponse(body, { status, headers: { "Cache-Control": "private, no-store", ...headers } }));

export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // liveness probe: no data, no auth (the container healthcheck cannot know the password)
  if (path === "/api/health") return next(req);
  // public surfaces are rate limited per client address before any work is done
  const name = surface(path);
  if (name) {
    const rule = limits()[name];
    const v = hit(`${name}:${clientKey(req)}`, rule.max, rule.windowMs);
    if (!v.ok) return text(req, "Too many requests. Try again shortly.", 429, { "Retry-After": String(v.retryAfter) });
  }
  // teammate sign-in and invitation pages: the password or the invitation token is the credential (rate limited above)
  if (path === "/studio/login" || /^\/studio\/invite\/[A-Za-z0-9_-]{40,100}$/.test(path) || path === "/api/studio/invite") return next(req);
  if (path === "/api/studio/session" && req.method === "POST") return next(req); // login / logout; the route checks credentials itself
  // read-only integration API: the Bearer API key is the credential (hashed lookup and scope checks in the route)
  if (path.startsWith("/api/v1/")) return next(req);
  // installable app files: no data in them
  // compiled scripts and styles of the app: needed by the public sign-in and invitation pages; they contain no data
  if (path.startsWith("/_next/static/")) return next(req);
  if (path === "/studio.webmanifest" || path === "/studio-sw.js" || path === "/studio-offline.html" || /^\/studio-icon-[a-z0-9-]+\.png$/.test(path)) return next(req);
  if (/^\/p\/[a-f0-9]{48}(\/[a-z0-9-]+)?$/.test(path)) return next(req);
  // hosted client demos: the unguessable slug is the credential (see app/d)
  if (/^\/d\/d[a-f0-9]{24}(\/[^?]*)?$/.test(path)) return next(req);
  // public proposal (/q) and invoice (/i) pages: the unguessable token is the credential
  if (/^\/(q|i)\/[a-f0-9]{48}(\/pdf)?$/.test(path)) return next(req);
  // client portal (P15): the unguessable token is the credential; file downloads sit under it
  if (/^\/portal\/[a-f0-9]{48}(\/file\/[a-f0-9]{24})?$/.test(path)) return next(req);
  // public unsubscribe page: the token is the credential
  if (/^\/u\/[a-f0-9]{48}$/.test(path)) return next(req);
  // provider webhooks: the HMAC signature over the raw body is the credential (checked in the route; no secret = off)
  if (/^\/api\/studio\/webhooks\/(resend|whatsapp)$/.test(path)) return next(req);
  if (
    !process.env.STUDIO_PASSWORD &&
    !path.startsWith("/api/studio") &&
    !path.startsWith("/studio")
  )
    return next(req);
  if (!process.env.STUDIO_PASSWORD || process.env.STUDIO_PASSWORD.length < 16)
    return text(req, "Set STUDIO_PASSWORD (16+ characters) in .env.local and restart. Sign in as owner.", 503);
  // password guessing: refuse for a while after repeated wrong credentials from one address
  const fail = limits().authFail;
  const failKey = `auth:${clientKey(req)}`;
  if (!peek(failKey, fail.max).ok)
    return text(req, "Too many failed sign-ins. Try again later.", 429, { "Retry-After": String(peek(failKey, fail.max).retryAfter) });
  const who = principalOf(req);
  if (who && who.via === "session") {
    // teammate session: the role matrix and the CSRF header apply here as well as in every route
    if (!who.csrfOk) return text(req, "Session check failed. Reload the page.", 403);
    if (!allowed(who.role, req.method, path)) return text(req, "Your role cannot open this.", 403);
  }
  if (!who) {
    if (req.headers.get("authorization")) hit(failKey, fail.max, fail.windowMs); // a bare first request is just the browser asking for the prompt
    return text(req, "Sign in as owner", 401, {
      "WWW-Authenticate": 'Basic realm="DesignVault", charset="UTF-8"',
    });
  }
  const res = next(req);
  res.headers.set("Cache-Control", "private, no-store");
  res.headers.set("X-Frame-Options", "SAMEORIGIN");
  return res;
}
