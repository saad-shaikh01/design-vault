import { z } from "zod";
import type { Fact } from "../model";

/** Pulls public contact facts out of one HTML page. Pure: no network, no DOM, nothing is rendered as HTML. */
const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return entities[e.toLowerCase()] ?? m;
  });
const control = /[\u0000-\u0008\u000b-\u001f\u007f]/g;
export const plain = (s: string, max = 200) => decode(s).replace(control, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function attrs(tag: string) {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z_:][-\w:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g))
    out[m[1].toLowerCase()] ??= decode(m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}
export function tags(html: string, name: string) {
  const out: { attrs: Record<string, string>; inner: string }[] = [];
  const re = new RegExp(`<${name}\\b([^>]*)>(?:([\\s\\S]*?)</${name}\\s*>)?`, "gi");
  for (const m of html.matchAll(re)) out.push({ attrs: attrs(m[1]), inner: m[2] ?? "" });
  return out;
}
export const withoutScripts = (html: string) =>
  html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, " ");
export const textOf = (html: string) => plain(withoutScripts(html).replace(/<[^>]+>/g, " "), 60_000);

const roles = /^(info|admin|office|contact|sales|support|hello|enquiries|enquiry|mail|reception|webmaster|bookings|booking|service|team)$/i;
const junk = /(\.(png|jpe?g|gif|webp|svg|css|js|ico|woff2?)$|sentry|wixpress|example\.|domain\.com|yourdomain|email\.com|@2x|noreply|no-reply)/i;
const emailSchema = z.email();
const socialHost = /^(?:www\.|m\.|web\.)?(facebook\.com|instagram\.com|linkedin\.com|x\.com|twitter\.com|youtube\.com|tiktok\.com)$/i;
const notProfile = /^\/(sharer|share|intent|dialog|plugins|tr|login|signin|signup|watch|hashtag|explore|policies|help|legal|privacy)\b/i;

export function socialLink(href: string, pageHost: string) {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return "";
  }
  if (!/^https?:$/.test(u.protocol) || !socialHost.test(u.hostname) || u.hostname.replace(/^www\./, "") === pageHost) return "";
  if (u.pathname.length < 2 || notProfile.test(u.pathname)) return "";
  return "https://" + u.hostname.replace(/^(www|m|web)\./, "") + u.pathname.replace(/\/$/, "");
}

function ldObjects(html: string) {
  const out: Record<string, unknown>[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      out.push(v as Record<string, unknown>);
      const g = (v as Record<string, unknown>)["@graph"];
      if (g) walk(g);
    }
  };
  for (const s of tags(html, "script"))
    if (/ld\+json/i.test(s.attrs.type ?? ""))
      try {
        walk(JSON.parse(s.inner.trim()));
      } catch {
        // malformed structured data is ignored
      }
  return out;
}
const str = (v: unknown) => (typeof v === "string" ? v : "");
function address(v: unknown) {
  if (typeof v === "string") return plain(v);
  if (!v || typeof v !== "object") return "";
  const a = v as Record<string, unknown>;
  const country = typeof a.addressCountry === "object" ? str((a.addressCountry as Record<string, unknown>).name) : str(a.addressCountry);
  return plain([a.streetAddress, a.addressLocality, a.addressRegion, a.postalCode, country].map(str).filter(Boolean).join(", "));
}
function ldHours(o: Record<string, unknown>) {
  const out: string[] = [];
  for (const h of [o.openingHours].flat()) if (typeof h === "string") out.push(h);
  for (const s of [o.openingHoursSpecification].flat())
    if (s && typeof s === "object") {
      const r = s as Record<string, unknown>;
      const days = [r.dayOfWeek].flat().map((d) => str(d).replace(/^.*\//, "").slice(0, 3)).filter(Boolean).join(", ");
      if (days && r.opens && r.closes) out.push(`${days} ${str(r.opens)}-${str(r.closes)}`);
    }
  return out.length ? plain(out.join("; "), 160) : "";
}

export function extractFacts(html: string, pageUrl: string): Fact[] {
  const found: Fact[] = [];
  const host = new URL(pageUrl).hostname.replace(/^www\./, "");
  const push = (kind: Fact["kind"], value: string, detail?: string) => {
    const v = plain(value, 200);
    if (v) found.push({ kind, value: v, source: pageUrl, ...(detail ? { detail } : {}) });
  };
  const email = (raw: string) => {
    const e = decode(raw).trim().replace(/^mailto:/i, "").split("?")[0].toLowerCase();
    if (!junk.test(e) && emailSchema.safeParse(e).success) push("email", e, roles.test(e.split("@")[0]) ? "role address" : "named address");
  };
  const phone = (raw: string) => {
    const v = decode(raw).replace(/^tel:/i, "").replace(/[^\d+()\-. ]/g, "").trim();
    const digits = v.replace(/\D/g, "");
    if (digits.length >= 7 && digits.length <= 15) push("phone", v);
  };
  for (const a of tags(withoutScripts(html), "a")) {
    const href = a.attrs.href ?? "";
    if (/^mailto:/i.test(href)) email(href);
    else if (/^tel:/i.test(href)) phone(href);
    const wa = /(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?(?:[^"']*&)?phone=|whatsapp:\/\/send\?(?:[^"']*&)?phone=)\+?(\d{7,15})/i.exec(href);
    if (wa) push("whatsapp", "+" + wa[1]);
    else if (/^https?:\/\/wa\.me\/message\//i.test(href)) push("whatsapp", href.split("?")[0]);
    const s = socialLink(href, host);
    if (s) push("social", s);
  }
  const body = withoutScripts(html);
  for (const m of textOf(html).matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g)) email(m[0]);
  for (const o of ldObjects(html)) {
    if (str(o.telephone)) phone(str(o.telephone));
    if (str(o.email)) email(str(o.email));
    const a = address(o.address);
    if (a.length > 6) push("address", a);
    const h = ldHours(o);
    if (h) push("hours", h);
    for (const s of [o.sameAs].flat()) {
      const link = socialLink(str(s), host);
      if (link) push("social", link);
    }
  }
  for (const a of tags(body, "address")) {
    const t = plain(a.inner.replace(/<[^>]+>/g, ", "), 200).replace(/(,\s*)+/g, ", ").replace(/^, |, $/g, "");
    if (t.length >= 8 && !/@/.test(t)) push("address", t);
  }
  if (!found.some((f) => f.kind === "hours")) {
    const m = /\b(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b[^.\n]{0,40}?\d{1,2}(?::\d{2})?\s?(?:am|pm)?\s?(?:-|–|to)\s?\d{1,2}(?::\d{2})?\s?(?:am|pm)?/i.exec(textOf(html));
    if (m) push("hours", m[0]);
  }
  // unique per kind, bounded so a page full of addresses cannot flood a lead
  const cap: Record<string, number> = { email: 5, phone: 5, whatsapp: 3, social: 8, address: 2, hours: 1 };
  const seen = new Set<string>(),
    count: Record<string, number> = {};
  return found.filter((f) => {
    const k = f.kind + "|" + f.value.toLowerCase().replace(/[^a-z0-9+@]/g, "");
    if (seen.has(k) || (count[f.kind] ?? 0) >= cap[f.kind]) return false;
    seen.add(k);
    count[f.kind] = (count[f.kind] ?? 0) + 1;
    return true;
  });
}

/** Same-host links worth reading next: contact and about pages. */
export function pageLinks(html: string, pageUrl: string) {
  const base = new URL(pageUrl);
  const out: { url: string; text: string }[] = [];
  for (const a of tags(withoutScripts(html), "a")) {
    const href = a.attrs.href;
    if (!href || /^(#|mailto:|tel:|javascript:|data:)/i.test(href)) continue;
    try {
      const u = new URL(href, base);
      if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "")) continue;
      u.hash = "";
      out.push({ url: u.href, text: plain(a.inner.replace(/<[^>]+>/g, " "), 80) });
    } catch {
      // not a usable link
    }
  }
  return out;
}
