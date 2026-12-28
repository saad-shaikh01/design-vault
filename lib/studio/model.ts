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
};
export function score(l: Lead) {
  const p = l.profile;
  return l.blocked
    ? 0
    : Math.min(
        100,
        (["Missing", "Social only", "Outdated"].includes(p.state)
          ? 35
          : p.website
            ? 10
            : 0) +
          (p.reviews >= 100 ? 15 : p.reviews >= 30 ? 10 : 0) +
          (p.rating >= 4 ? 10 : 0) +
          (p.phone || p.email ? 15 : 0) +
          (p.services ? 5 : 0) +
          Math.min(20, (l.audit?.findings.length || 0) * 10),
      );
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
