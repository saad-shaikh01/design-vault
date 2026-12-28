import { z } from "zod";
export const stages = [
  "New",
  "Qualified",
  "Demo ready",
  "Contacted",
  "Interested",
  "Meeting",
  "Proposal",
  "Won",
  "Delivered",
  "Lost",
] as const;
export const states = [
  "Unknown",
  "Existing",
  "Outdated",
  "Missing",
  "Social only",
] as const;
const short = z.string().trim().max(200).default("");
export const link = z
  .string()
  .trim()
  .max(1200)
  .refine((v) => {
    if (!v) return true;
    try {
      const u = new URL(v);
      return (
        /^https?:$/.test(u.protocol) &&
        !u.username &&
        !u.password &&
        !/[\r\n]/.test(v)
      );
    } catch {
      return false;
    }
  }, "Use an HTTP or HTTPS address")
  .default("");
export const profile = z
  .object({
    name: z.string().trim().min(1).max(140),
    industry: short,
    city: short,
    contact: short,
    email: z.union([z.email(), z.literal("")]).default(""),
    phone: short,
    website: link,
    source: short,
    state: z.enum(states).default("Unknown"),
    reviews: z.coerce.number().int().min(0).max(1e8).default(0),
    rating: z.coerce.number().min(0).max(5).default(0),
    services: z.string().trim().max(1000).default(""),
    hours: short,
    about: z.string().trim().max(1800).default(""),
    social: link,
    placeId: short,
  })
  .transform((p) => ({
    ...p,
    state:
      p.website && p.state !== "Outdated" ? ("Existing" as const) : p.state,
  }));
export type Profile = z.output<typeof profile>;
export const copy = z.object({
  headline: z.string().trim().min(1).max(150),
  intro: z.string().trim().min(1).max(600),
  cta: z.string().trim().min(1).max(50),
});
export const offer = z.object({
  scope: z.string().trim().min(1).max(1600),
  price: z.coerce.number().min(1).max(1e7),
  timeline: z.string().trim().min(1).max(100),
  booking: link,
  payment: link,
  invoice: short,
  delivery: link,
});
export type Audit = {
  date: string;
  url: string;
  findings: string[];
  metrics: {
    device: string;
    performance: number;
    seo: number;
    accessibility: number;
    lcp: string;
  }[];
  images: Record<string, string>;
};
export type Demo = z.infer<typeof copy> & {
  reference: string;
  accent: string;
  style: string;
  art: string;
};
export type Snapshot = {
  profile: Profile;
  demo: Demo;
  offer: z.output<typeof offer>;
  audit?: Audit;
  expires: number;
  token: string;
  tracking: boolean;
  accepted?: string;
  approved?: string;
};
export type Lead = {
  id: string;
  version: number;
  profile: Profile;
  stage: (typeof stages)[number];
  created: string;
  events: { date: string; text: string }[];
  follow: string;
  blocked: boolean;
  audit?: Audit;
  demo?: Demo;
  share?: Snapshot;
  paid?: boolean;
  files: { id: string; name: string }[];
  art?: string;
  views: number;
  opens: number;
  sent: number;
  channel?: string;
  tags?: string[];
  /** The person agreed to receive WhatsApp messages from the owner (P5). Needed for the Cloud API. */
  optIn?: { at: string; note: string };
  /** Facts and site diagnosis read from the business's own public pages (P10). */
  enrichment?: Enrichment;
};
/** Site diagnosis tag found by enrichment (P10). Tags feed the score and the pitch's first line. */
export const diagnosisTags = [
  "no-https",
  "no-viewport",
  "slow",
  "old-builder",
  "no-contact-form",
  "no-booking",
  "broken-links",
] as const;
export type DiagnosisTag = (typeof diagnosisTags)[number];
export type Fact = {
  kind: "email" | "phone" | "whatsapp" | "social" | "address" | "hours";
  value: string;
  /** public page the value was read from */
  source: string;
  detail?: string;
};
export type Enrichment = {
  at: string;
  site: string;
  facts: Fact[];
  diagnosis: { tag: DiagnosisTag; detail: string; source: string }[];
  /** pages that were not fetched, with the reason (robots.txt, login page, error) */
  skipped: { url: string; reason: string }[];
};

/** Owner-editable scoring weights (P10). Defaults reproduce the original fixed formula. */
export type ScoreWeights = {
  siteGap: number;
  hasWebsite: number;
  reviews100: number;
  reviews30: number;
  rating4: number;
  hasContact: number;
  noContact: number;
  services: number;
  auditFinding: number;
  auditCap: number;
  diagnosis: Record<DiagnosisTag, number>;
  diagnosisCap: number;
};
export const defaultWeights: ScoreWeights = {
  siteGap: 35,
  hasWebsite: 10,
  reviews100: 15,
  reviews30: 10,
  rating4: 10,
  hasContact: 15,
  noContact: 0,
  services: 5,
  auditFinding: 10,
  auditCap: 20,
  diagnosis: {
    "no-https": 5,
    "no-viewport": 5,
    slow: 5,
    "old-builder": 5,
    "no-contact-form": 5,
    "no-booking": 5,
    "broken-links": 5,
  },
  diagnosisCap: 20,
};
let activeWeights: ScoreWeights = defaultWeights;
export const setScoreWeights = (w: ScoreWeights) => (activeWeights = w);
export const getScoreWeights = () => activeWeights;
export type ScoreItem = { label: string; points: number };
/** Every contribution to the score, in order, so the UI can explain it ("+35 no website"). */
export function scoreItems(l: Lead, w: ScoreWeights = activeWeights): ScoreItem[] {
  if (l.blocked) return [{ label: "Do not contact", points: 0 }];
  const p = l.profile;
  const out: ScoreItem[] = [];
  const add = (label: string, points: number) => points && out.push({ label, points });
  if (["Missing", "Social only", "Outdated"].includes(p.state))
    add(
      p.state === "Outdated"
        ? "Outdated website"
        : p.state === "Missing"
          ? "No website"
          : "Social page only, no website",
      w.siteGap,
    );
  else if (p.website) add("Has a website", w.hasWebsite);
  if (p.reviews >= 100) add(p.reviews + " reviews", w.reviews100);
  else if (p.reviews >= 30) add(p.reviews + " reviews", w.reviews30);
  if (p.rating >= 4) add(p.rating + "★ rating", w.rating4);
  if (p.phone || p.email) add("Has contact details", w.hasContact);
  else add("No contact info", w.noContact);
  if (p.services) add("Services listed", w.services);
  const findings = l.audit?.findings.length || 0;
  if (findings)
    add(
      findings + " website audit finding" + (findings === 1 ? "" : "s"),
      Math.min(w.auditCap, findings * w.auditFinding),
    );
  const tags = l.enrichment?.diagnosis ?? [];
  const seen = new Set<string>();
  let sum = 0;
  const parts: ScoreItem[] = [];
  for (const d of tags) {
    if (seen.has(d.tag)) continue;
    seen.add(d.tag);
    const pts = w.diagnosis[d.tag] ?? 0;
    if (pts) parts.push({ label: d.tag.replaceAll("-", " ") + " (site check)", points: pts });
    sum += pts;
  }
  out.push(...parts);
  // the cap applies to the combined diagnosis contribution
  if (sum > w.diagnosisCap) out.push({ label: "Site check cap", points: w.diagnosisCap - sum });
  return out;
}
export function score(l: Lead, w: ScoreWeights = activeWeights) {
  if (l.blocked) return 0;
  return Math.max(0, Math.min(100, scoreItems(l, w).reduce((n, i) => n + i.points, 0)));
}
export const today = () => new Date().toISOString().slice(0, 10);
export function log(l: Lead, text: string) {
  l.events.unshift({ date: new Date().toISOString(), text });
}
export function duplicate(a: Profile, b: Profile) {
  const phone = (p: Profile) => p.phone.replace(/\D/g, "");
  const normalize = (s: string) =>
    s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return !!(
    (a.placeId && a.placeId === b.placeId) ||
    (phone(a).length >= 7 && phone(a) === phone(b)) ||
    (a.email && a.email.toLowerCase() === b.email.toLowerCase()) ||
    (a.website &&
      new URL(a.website).hostname.replace(/^www\./, "") ===
        new URL(b.website || "https://invalid.invalid").hostname.replace(
          /^www\./,
          "",
        )) ||
    (normalize(a.name) === normalize(b.name) &&
      normalize(a.city) === normalize(b.city))
  );
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
/**
 * Hash keys with the same meaning as `duplicate()`: two profiles are duplicates when they share a key.
 * Lets a large import compare in O(n) with a Set instead of O(n²) pairwise checks.
 */
export function dupKeys(p: Profile): string[] {
  const keys: string[] = [];
  if (p.placeId) keys.push("p:" + p.placeId);
  const phone = p.phone.replace(/\D/g, "");
  if (phone.length >= 7) keys.push("t:" + phone);
  if (p.email) keys.push("e:" + p.email.toLowerCase());
  const host = p.website ? hostOf(p.website) : "";
  if (host) keys.push("h:" + host);
  keys.push("n:" + norm(p.name) + "|" + norm(p.city));
  return keys;
}
