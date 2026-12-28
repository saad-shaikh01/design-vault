/**
 * Small in-memory fixed-window rate limiter. Studio is one Node process (see DEPLOY.md), so a Map is enough.
 * Limits are per client address; behind a reverse proxy set STUDIO_TRUST_PROXY=1 so the address comes from the
 * proxy's X-Forwarded-For (the last entry, which is the one the proxy appended itself). Without it every
 * caller shares one bucket, which is deliberately conservative.
 */
type Bucket = { n: number; reset: number };
const buckets = new Map<string, Bucket>();
const MAX_KEYS = 20_000;

export type Verdict = { ok: boolean; retryAfter: number };

export function hit(key: string, max: number, windowMs: number, now = Date.now()): Verdict {
  let b = buckets.get(key);
  if (!b || b.reset <= now) {
    if (buckets.size >= MAX_KEYS) prune(now);
    b = { n: 0, reset: now + windowMs };
    buckets.set(key, b);
  }
  b.n += 1;
  return { ok: b.n <= max, retryAfter: Math.max(1, Math.ceil((b.reset - now) / 1000)) };
}
/** Reads the counter without counting (used to refuse before checking credentials again). */
export function peek(key: string, max: number, now = Date.now()): Verdict {
  const b = buckets.get(key);
  if (!b || b.reset <= now) return { ok: true, retryAfter: 0 };
  return { ok: b.n < max, retryAfter: Math.max(1, Math.ceil((b.reset - now) / 1000)) };
}
export function clearLimits() {
  buckets.clear();
}
function prune(now: number) {
  for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
  if (buckets.size >= MAX_KEYS) buckets.clear(); // under attack: forget everyone rather than grow without bound
}

export const trustProxy = (env: Record<string, string | undefined> = process.env) => env.STUDIO_TRUST_PROXY === "1";

export function clientKey(req: Request, env: Record<string, string | undefined> = process.env) {
  if (!trustProxy(env)) return "shared";
  const xff = req.headers.get("x-forwarded-for");
  const last = xff?.split(",").pop()?.trim();
  // keep the key short and free of odd characters
  return last && /^[0-9a-fA-F:.]{2,45}$/.test(last) ? last : "unknown";
}

const num = (v: string | undefined, d: number) => (Number(v) > 0 ? Number(v) : d);
/** Defaults can be tuned with env vars; all are per client address. */
export function limits(env: Record<string, string | undefined> = process.env) {
  return {
    unsubscribe: { max: num(env.STUDIO_RATE_UNSUBSCRIBE, 30), windowMs: 60_000 },
    pitch: { max: num(env.STUDIO_RATE_PITCH, 180), windowMs: 60_000 },
    webhook: { max: num(env.STUDIO_RATE_WEBHOOK, 600), windowMs: 60_000 },
    session: { max: num(env.STUDIO_RATE_SESSION, 40), windowMs: 60_000 },
    api: { max: num(env.STUDIO_RATE_API, 120), windowMs: 60_000 },
    // P14 proposal and invoice pages, P15 client portal, P11 hosted demos: coarse edge limit in front of each route's own limiter
    document: { max: num(env.STUDIO_RATE_DOCUMENT, 120), windowMs: 60_000 },
    portal: { max: num(env.STUDIO_RATE_PORTAL, 240), windowMs: 60_000 },
    demo: { max: num(env.STUDIO_RATE_DEMO, 600), windowMs: 60_000 },
    authFail: { max: num(env.STUDIO_RATE_AUTH_FAIL, 10), windowMs: 15 * 60_000 },
  };
}
export type LimitName = keyof ReturnType<typeof limits>;

/** Which public surface a path belongs to, if any. */
export function surface(path: string): LimitName | undefined {
  if (path.startsWith("/u/")) return "unsubscribe";
  if (path.startsWith("/p/")) return "pitch";
  if (path.startsWith("/api/studio/webhooks/")) return "webhook";
  if (path === "/api/studio/session" || path === "/api/studio/invite" || path.startsWith("/studio/invite/") || path === "/studio/login") return "session";
  if (path.startsWith("/api/v1/")) return "api";
  if (path.startsWith("/q/") || path.startsWith("/i/")) return "document";
  if (path.startsWith("/portal/")) return "portal";
  if (path.startsWith("/d/")) return "demo";
  return undefined;
}
