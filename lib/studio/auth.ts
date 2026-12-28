import { createHash, timingSafeEqual } from "node:crypto";
import { allowed, type Role } from "./team/roles";
import { audit } from "./team/audit";
import { csrfMatches, lookupSession } from "./team/users";

export const SESSION_COOKIE = "studio_session";
export const CSRF_COOKIE = "studio_csrf";

/** Who is calling. The single owner login (HTTP Basic, STUDIO_PASSWORD) is unchanged and is always the owner. */
export type Principal = { id: string; name: string; role: Role; via: "basic" | "session"; csrfOk: boolean };

function basicOwner(req: Request) {
  const password = process.env.STUDIO_PASSWORD;
  if (!password || password.length < 16) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(
    digest(req.headers.get("authorization") || ""),
    digest("Basic " + Buffer.from("owner:" + password).toString("base64")),
  );
}
export function cookieValue(req: Request, name: string) {
  const raw = req.headers.get("cookie");
  if (!raw) return "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}
const safeMethod = (m: string) => m === "GET" || m === "HEAD" || m === "OPTIONS";

/** Resolves the caller from Basic credentials or a server-side session cookie. Never trusts a client-supplied role. */
export function principalOf(req: Request, now = new Date()): Principal | null {
  if (basicOwner(req)) return { id: "owner", name: "Owner", role: "owner", via: "basic", csrfOk: true };
  const token = cookieValue(req, SESSION_COOKIE);
  if (!token) return null;
  const info = lookupSession(token, now);
  if (!info) return null;
  return {
    id: info.user.id,
    name: info.user.name,
    role: info.user.role,
    via: "session",
    // cookie sessions are ambient credentials, so mutations also need the per-session CSRF header (besides the Origin check)
    csrfOk: safeMethod(req.method) || csrfMatches(info, req.headers.get("x-csrf-token")),
  };
}
/** Signed in and allowed to do this request (role matrix, CSRF for cookie sessions). */
export function operator(req: Request) {
  const p = principalOf(req);
  if (!p || !p.csrfOk) return false;
  const u = new URL(req.url);
  if (p.role === "viewer" && (u.searchParams.has("format") || u.searchParams.has("zip") || u.searchParams.has("codex"))) return false; // no exports for viewers
  if (!allowed(p.role, req.method, u.pathname)) return false;
  // per-user audit trail of every change request (who, what path); bodies and secrets are never recorded
  if (!safeMethod(req.method)) audit({ id: p.id, name: p.name, role: p.role }, "api." + req.method.toLowerCase(), u.pathname);
  return true;
}
/** Response for a request `operator()` refused: 401 when nobody is signed in, 403 when someone is but may not. */
export function deny(req: Request) {
  const p = principalOf(req);
  const status = p ? 403 : 401;
  return Response.json({ error: p ? (p.csrfOk ? "Your role cannot do that" : "Session check failed. Reload the page.") : "Sign in required" }, { status, headers: { "Cache-Control": "private, no-store" } });
}
