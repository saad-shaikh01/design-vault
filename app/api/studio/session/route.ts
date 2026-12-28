import { cookieValue, deny, operator, principalOf, SESSION_COOKIE } from "../../../../lib/studio/auth";
import { limited, localPost } from "../../../../lib/studio/http";
import { fail, json } from "../../../../lib/studio/api/common";
import { clientKey, hit, limits, peek } from "../../../../lib/studio/security/limit";
import { login, logout } from "../../../../lib/studio/team/users";
import { clearCookies, sessionCookies, withCookies } from "../../../../lib/studio/team/cookies";

/** Who am I (any role). */
export async function GET(r: Request) {
  if (!operator(r)) return deny(r);
  const p = principalOf(r)!;
  return json({ name: p.name, role: p.role, via: p.via });
}
/**
 * Teammate sign-in and sign-out. Public on purpose (the password is the credential): the origin check, a
 * per-address and per-email lockout and one identical error for every failure keep it from being a guessing oracle.
 */
export async function POST(r: Request) {
  try {
    localPost(r);
    const b = (await (await limited(r, 4_000)).json()) as { op?: string; email?: string; password?: string };
    if (b.op === "logout") {
      logout(cookieValue(r, SESSION_COOKIE));
      return withCookies(json({ ok: true }), clearCookies(r));
    }
    if (b.op !== "login") throw Error("Action unavailable");
    const fail_ = limits().authFail;
    const ip = clientKey(r);
    const keys = [`login-ip:${ip}`, `login-email:${String(b.email ?? "").trim().toLowerCase().slice(0, 254)}`];
    for (const k of keys) {
      const v = peek(k, fail_.max);
      if (!v.ok) return new Response(JSON.stringify({ error: "Too many sign-in attempts. Try again later." }), { status: 429, headers: { "Retry-After": String(v.retryAfter), "Content-Type": "application/json", "Cache-Control": "private, no-store" } });
    }
    try {
      const s = login(String(b.email ?? ""), String(b.password ?? ""), { ip, ua: r.headers.get("user-agent") ?? "" });
      return withCookies(json({ ok: true, name: s.user.name, role: s.user.role }), sessionCookies(r, s.token, s.csrf));
    } catch (e) {
      for (const k of keys) hit(k, fail_.max, fail_.windowMs);
      return json({ error: (e as Error).message }, 401);
    }
  } catch (e) {
    return fail(e);
  }
}
