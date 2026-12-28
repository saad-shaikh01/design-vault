import { db } from "../store";
import { log, type Audit, type Enrichment, type Fact, type Lead } from "../model";
import { diagnose, type Page } from "./diagnose";
import { extractFacts, pageLinks } from "./extract";
import { denyAll, robotsFor, type Robots } from "./robots";
import { checkUrl, safeFetch, type Fetcher } from "./safe-fetch";

/** At most one request per host per `minMs`. The clock and the sleep are injectable for tests. */
export class HostLimiter {
  private last = new Map<string, number>();
  constructor(
    private minMs = 1500,
    private now = () => Date.now(),
    private sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  ) {}
  async wait(host: string) {
    const gap = (this.last.get(host) ?? -Infinity) + this.minMs - this.now();
    if (gap > 0) await this.sleep(gap);
    this.last.set(host, this.now());
  }
}
const shared = new HostLimiter();

/** Pages that need a login or hold personal data are never read, whatever robots.txt says. */
const gated = /\/(?:wp-admin|wp-login|login|log-in|signin|sign-in|signup|register|account|my-account|member|members|admin|dashboard|cart|checkout|basket|portal)(?:\/|\.|$)/i;
const robotsTtl = 24 * 3600_000;

async function robotsOf(origin: string, host: string, ctx: Required<Pick<Ctx, "fetch" | "limiter">> & { now: Date }): Promise<Robots> {
  const d = db();
  const row = d.prepare("SELECT body,status,fetched_at FROM robots_cache WHERE host=?").get(host) as { body: string; status: number; fetched_at: string } | undefined;
  if (row && ctx.now.getTime() - Date.parse(row.fetched_at) < robotsTtl) return robotsFor(row.status, row.body);
  let status = 599,
    body = "";
  try {
    await ctx.limiter.wait(host);
    const r = await ctx.fetch(origin + "/robots.txt", { maxBytes: 300_000, accept: "text/plain" });
    status = r.status;
    body = r.body;
  } catch {
    return denyAll; // cannot read it: stay out, do not cache
  }
  d.prepare("INSERT INTO robots_cache(host,body,status,fetched_at) VALUES(?,?,?,?) ON CONFLICT(host) DO UPDATE SET body=excluded.body,status=excluded.status,fetched_at=excluded.fetched_at").run(host, body.slice(0, 300_000), status, ctx.now.toISOString());
  return robotsFor(status, body);
}

export type Ctx = { fetch?: Fetcher; now?: Date; limiter?: HostLimiter; audit?: Audit; maxLinkChecks?: number };
const pick = (links: { url: string; text: string }[], re: RegExp) => links.find((l) => re.test(new URL(l.url).pathname) || re.test(l.text))?.url;

/** Reads the business's own home, contact and about pages (robots.txt honoured, one request per host per 1.5 s). */
export async function enrichSite(website: string, c: Ctx = {}): Promise<Enrichment> {
  const fetch = c.fetch ?? safeFetch,
    limiter = c.limiter ?? shared,
    now = c.now ?? new Date();
  const start = checkUrl(website);
  const host = start.hostname;
  const skipped: Enrichment["skipped"] = [];
  const robots = await robotsOf(start.origin, host, { fetch, limiter, now });
  const read = async (url: string, maxBytes = 2_500_000): Promise<Page | undefined> => {
    const u = new URL(url);
    if (gated.test(u.pathname)) return void skipped.push({ url, reason: "login or account page, never read" });
    if (!robots.allowed(u.pathname + u.search)) return void skipped.push({ url, reason: "robots.txt asks not to read this page" });
    await limiter.wait(host);
    try {
      const r = await fetch(url, { maxBytes });
      if (r.status === 401 || r.status === 403) return void skipped.push({ url, reason: "needs a login (HTTP " + r.status + ")" });
      if (r.status >= 400) return void skipped.push({ url, reason: "HTTP " + r.status });
      if (!/html|xml/i.test(r.headers["content-type"] ?? "text/html") ) return void skipped.push({ url, reason: "not a web page" });
      if (/<input\b[^>]+type=["']?password/i.test(r.body)) return void skipped.push({ url, reason: "login form, never read" });
      return { url: r.url, html: r.body, ms: r.ms, bytes: r.bytes };
    } catch (e) {
      skipped.push({ url, reason: e instanceof Error ? e.message.slice(0, 120) : "could not be read" });
    }
  };
  const home = await read(start.href);
  if (!home) throw Error("Could not read the website: " + (skipped[0]?.reason ?? "unknown error"));
  const pages = [home];
  const links = pageLinks(home.html, home.url);
  const extra = [pick(links, /contact|reach|find-us|get-in-touch|enquir/i) ?? new URL("/contact", home.url).href, pick(links, /about|who-we-are|our-story|team/i) ?? new URL("/about", home.url).href];
  for (const url of [...new Set(extra)].slice(0, 2)) {
    const guessed = !links.some((l) => l.url === url);
    const p = await read(url, 1_500_000);
    if (p) pages.push(p);
    else if (guessed) skipped.pop(); // a guessed address that does not exist is not worth reporting
  }
  // broken links: a few same-site links from the home page, politely
  const toCheck = [...new Set(links.map((l) => l.url))]
    .filter((u) => !gated.test(new URL(u).pathname) && !/\.(pdf|jpe?g|png|gif|webp|zip|docx?)$/i.test(u) && !pages.some((p) => p.url === u))
    .slice(0, c.maxLinkChecks ?? 8);
  const broken: string[] = [];
  let checked = 0;
  for (const url of toCheck) {
    if (!robots.allowed(new URL(url).pathname + new URL(url).search)) continue;
    await limiter.wait(host);
    try {
      const r = await fetch(url, { maxBytes: 200_000 });
      checked++;
      if (r.status === 404 || r.status === 410) broken.push(url);
    } catch (e) {
      // pages larger than the limit exist; timeouts say nothing about a link
      if (/too large|too long/i.test(e instanceof Error ? e.message : "")) checked++;
    }
  }
  const facts: Fact[] = pages.flatMap((p) => extractFacts(p.html, p.url));
  const seen = new Set<string>();
  const unique = facts.filter((f) => {
    const k = f.kind + "|" + f.value.toLowerCase();
    return !seen.has(k) && !!seen.add(k);
  });
  return {
    at: now.toISOString(),
    site: home.url,
    facts: unique,
    diagnosis: diagnose({ pages, checked, broken, year: now.getUTCFullYear(), audit: c.audit }),
    skipped,
  };
}

const bestEmail = (f: Fact[]) => f.filter((x) => x.kind === "email").sort((a, b) => +(a.detail === "role address") - +(b.detail === "role address"))[0];
/** Stores the result on the lead and fills only EMPTY profile fields, naming the page each value came from. */
export function applyEnrichment(l: Lead, e: Enrichment) {
  const p = l.profile,
    filled: string[] = [];
  const email = bestEmail(e.facts);
  if (!p.email && email) {
    p.email = email.value;
    filled.push("email from " + email.source);
  }
  const phone = e.facts.find((f) => f.kind === "phone");
  if (!p.phone && phone) {
    p.phone = phone.value;
    filled.push("phone from " + phone.source);
  }
  const social = e.facts.find((f) => f.kind === "social");
  if (!p.social && social) {
    p.social = social.value;
    filled.push("social profile from " + social.source);
  }
  const hours = e.facts.find((f) => f.kind === "hours");
  if (!p.hours && hours) {
    p.hours = hours.value.slice(0, 200);
    filled.push("opening hours from " + hours.source);
  }
  l.enrichment = e;
  log(
    l,
    `Website check: ${e.facts.length} contact fact${e.facts.length === 1 ? "" : "s"}, ${e.diagnosis.length} finding${e.diagnosis.length === 1 ? "" : "s"}` +
      (filled.length ? `. Filled ${filled.join("; ")}` : ""),
  );
  return filled;
}

