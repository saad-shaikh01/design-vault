import { trustProxy } from "./limit";

type Env = Record<string, string | undefined>;
/** Headers added to every response by proxy.ts. Routes that set their own stricter values keep them. */
export function securityHeaders(path: string, req: Request, env: Env = process.env): Record<string, string> {
  const h: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "X-Frame-Options": "SAMEORIGIN",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  };
  const https = env.STUDIO_HTTPS === "1" || (trustProxy(env) && req.headers.get("x-forwarded-proto") === "https");
  if (https) h["Strict-Transport-Security"] = "max-age=31536000";
  if (path.startsWith("/studio") || path.startsWith("/api") || path.startsWith("/p/") || path.startsWith("/u/"))
    h["X-Robots-Tag"] = "noindex, nofollow, noarchive";
  // Studio pages use Next's own inline bootstrap, so no script-src here; this still blocks framing, plugins and form hijacking.
  if (path === "/studio" || path.startsWith("/studio/"))
    h["Content-Security-Policy"] = "frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'";
  return h;
}
