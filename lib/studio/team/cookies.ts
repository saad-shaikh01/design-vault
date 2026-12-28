import { CSRF_COOKIE, SESSION_COOKIE } from "../auth";
import { SESSION_HOURS } from "./users";

const secure = (req: Request) =>
  process.env.STUDIO_HTTPS === "1" || (process.env.STUDIO_TRUST_PROXY === "1" && req.headers.get("x-forwarded-proto") === "https");
/** Session cookie: HttpOnly (scripts cannot read it), SameSite=Strict, Secure on https. The CSRF value is readable on purpose (double submit). */
export function sessionCookies(req: Request, token: string, csrf: string): string[] {
  const base = `Path=/; Max-Age=${SESSION_HOURS * 3600}; SameSite=Strict${secure(req) ? "; Secure" : ""}`;
  return [`${SESSION_COOKIE}=${token}; HttpOnly; ${base}`, `${CSRF_COOKIE}=${csrf}; ${base}`];
}
export function clearCookies(req: Request): string[] {
  const base = `Path=/; Max-Age=0; SameSite=Strict${secure(req) ? "; Secure" : ""}`;
  return [`${SESSION_COOKIE}=; HttpOnly; ${base}`, `${CSRF_COOKIE}=; ${base}`];
}
export function withCookies(res: Response, cookies: string[]) {
  for (const c of cookies) res.headers.append("Set-Cookie", c);
  return res;
}
