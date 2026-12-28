/**
 * Small in-memory sliding-window limiter for the public portal. Studio runs as one Next.js instance (see the plan),
 * so a process-local counter is enough; P9's edge limits sit in front of it and do not conflict.
 */
type Hit = { at: number[] };
export class Limiter {
  private hits = new Map<string, Hit>();
  constructor(public clock: () => number = Date.now) {}
  /** Returns 0 when allowed, otherwise the seconds to wait. */
  take(key: string, max: number, windowMs: number) {
    const now = this.clock();
    const h = this.hits.get(key) ?? { at: [] };
    h.at = h.at.filter((t) => now - t < windowMs);
    if (h.at.length >= max) {
      this.hits.set(key, h);
      return Math.max(1, Math.ceil((h.at[0] + windowMs - now) / 1000));
    }
    h.at.push(now);
    this.hits.set(key, h);
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (!v.at.some((t) => now - t < windowMs)) this.hits.delete(k);
    return 0;
  }
  reset() {
    this.hits.clear();
  }
}
export const portalLimiter = new Limiter();
const scale = () => Math.max(1, Number(process.env.STUDIO_PORTAL_RATE_SCALE) || 1);
export const LIMITS = {
  /** page and file reads per client address */
  read: () => ({ max: 120 * scale(), windowMs: 60_000 }),
  /** form posts per client address */
  write: () => ({ max: 40 * scale(), windowMs: 60_000 }),
  /** uploads per link */
  upload: () => ({ max: 20 * scale(), windowMs: 10 * 60_000 }),
  /** requests with an unknown, revoked or malformed link per client address: slows token guessing */
  miss: () => ({ max: 15 * scale(), windowMs: 10 * 60_000 }),
};
