import { z } from "zod";
import { db } from "../store";
import { COUNTRY_ISOS, missingCloudEnv } from "./whatsapp";
import { VARIABLES } from "./vars";

export const HARD_CAP = 100;
const hour = z.coerce.number().int().min(0).max(24);
const tz = z.string().trim().min(1).max(64).refine((v) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: v });
    return true;
  } catch {
    return false;
  }
}, "Unknown time zone");
const address = (label: string) =>
  z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .regex(/^$|^[^\s@<>,;"()]+@[^\s@<>,;"()]+\.[a-z]{2,}$/, `Enter a valid ${label} address`);
/** An approved WhatsApp template and the lead variables that fill its {{1}}, {{2}}… placeholders in order. */
const waTemplate = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{0,512}$/, "Template names use lowercase letters, digits and underscores")
    .default(""),
  language: z
    .string()
    .trim()
    .regex(/^[a-z]{2,3}(_[A-Za-z]{2})?$/, "Use a language code such as en or en_GB")
    .default("en"),
  params: z.array(z.enum(VARIABLES.filter((v) => v !== "unsubscribe_link") as [string, ...string[]])).max(10).default([]),
});
export const messagingSettings = z
  .object({
    sender: z.string().trim().max(120).default(""),
    postalAddress: z.string().trim().max(300).default(""),
    emailCap: z.coerce.number().int().min(1).max(HARD_CAP).default(10),
    whatsappCap: z.coerce.number().int().min(1).max(HARD_CAP).default(10),
    windowStart: hour.default(9),
    windowEnd: hour.default(18),
    timezone: tz.default("UTC"),
    /** Email delivery (P4). Credentials are never stored here: they come from environment variables. */
    emailProvider: z.enum(["mock", "smtp", "resend"]).default("mock"),
    /** Real delivery stays off until the owner switches it on explicitly. */
    realSending: z.boolean().default(false),
    fromEmail: address("from").default(""),
    replyTo: address("reply-to").default(""),
    domainCap: z.coerce.number().int().min(1).max(50).default(3),
    spacingMin: z.coerce.number().int().min(0).max(600).default(45),
    spacingMax: z.coerce.number().int().min(0).max(900).default(150),
    warmup: z.boolean().default(true),
    /** First day of the warm-up ramp (YYYY-MM-DD, settings time zone); set when real sending is first enabled. */
    /**
     * WhatsApp (P5). "mock": nothing is delivered. "assisted": Studio builds a wa.me link and the
     * owner presses Send in WhatsApp. "cloud": WhatsApp Business Cloud API, only after whatsappLive.
     */
    whatsappMode: z.enum(["mock", "assisted", "cloud"]).default("mock"),
    /** The Cloud API is used only when this is on (explicit confirmation) and whatsappMode is cloud. */
    whatsappLive: z.boolean().default(false),
    /** Country used for numbers written without a country code (ISO code, e.g. PK). */
    defaultCountry: z.enum(["", ...COUNTRY_ISOS] as [string, ...string[]]).default(""),
    whatsappTemplates: z
      .object({ first: waTemplate.prefault({}), followup: waTemplate.prefault({}) })
      .prefault({}),
    warmupStart: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).default(""),
  })
  .refine((s) => s.spacingMin <= s.spacingMax, {
    message: "The longest gap must not be shorter than the shortest",
    path: ["spacingMax"],
  })
  .refine((s) => !s.realSending || (s.emailProvider !== "mock" && !!s.fromEmail), {
    message: "Choose SMTP or Resend and enter a from address before turning real sending on",
    path: ["realSending"],
  })
  .refine((s) => s.spacingMin <= s.spacingMax, {
    message: "The longest gap must not be shorter than the shortest",
    path: ["spacingMax"],
  })
  .refine((s) => !s.realSending || (s.emailProvider !== "mock" && !!s.fromEmail), {
    message: "Choose SMTP or Resend and enter a from address before turning real sending on",
    path: ["realSending"],
  })
  .refine((s) => !s.whatsappLive || (s.whatsappMode === "cloud" && !!s.whatsappTemplates.first.name), {
    message: "Choose Cloud API and map an approved first-message template before turning live WhatsApp on",
    path: ["whatsappLive"],
  })
  .refine((s) => s.windowStart < s.windowEnd, {
    message: "The send window must end after it starts",
    path: ["windowEnd"],
  });
export type MessagingSettings = z.output<typeof messagingSettings>;

export function getSettings(): MessagingSettings {
  const row = db()
    .prepare("SELECT value FROM studio_settings WHERE name='messaging'")
    .get() as { value: string } | undefined;
  let saved: Record<string, unknown> = {};
  try {
    saved = row ? JSON.parse(row.value) : {};
  } catch {
    saved = {};
  }
  const parsed = messagingSettings.safeParse(saved);
  const s = parsed.success ? parsed.data : messagingSettings.parse({});
  return { ...s, sender: s.sender || process.env.STUDIO_SENDER || "" };
}
export function saveSettings(input: unknown, now = new Date()) {
  const before = getSettings();
  const patch = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const { confirmRealSending, confirmRealWhatsapp, ...rest } = patch;
  // partial updates keep what they do not mention (older callers only send the P3 fields)
  const s = messagingSettings.parse({ ...before, ...rest });
  if (s.realSending && !before.realSending) {
    if (confirmRealSending !== true)
      throw Error("Turning real sending on needs an explicit confirmation");
    s.warmupStart = zoned(now, s.timezone).date;
  }
  if (s.whatsappLive && !before.whatsappLive && confirmRealWhatsapp !== true)
    throw Error("Turning live WhatsApp sending on needs an explicit confirmation");
  db()
    .prepare(
      "INSERT INTO studio_settings(name,value) VALUES('messaging',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
    )
    .run(JSON.stringify(s));
  return getSettings();
}

export type Channel = "email" | "whatsapp";
/** True when email goes to a real provider (never the default). */
export const realEmail = (s = getSettings()) => s.realSending && s.emailProvider !== "mock";
export type WhatsappMode = "mock" | "assisted" | "cloud";
/** The WhatsApp mode in force. "cloud" only when selected and switched on; otherwise nothing real can be sent. */
export const whatsappEffective = (s = getSettings()): WhatsappMode =>
  s.whatsappMode === "cloud" ? (s.whatsappLive ? "cloud" : "mock") : s.whatsappMode;
/** What must be filled in before a channel may send. Empty means ready. */
export function missingSettings(channel: Channel, s = getSettings()) {
  const missing: string[] = [];
  if (!s.sender) missing.push("sender name");
  if (channel === "email" && !s.postalAddress) missing.push("postal address");
  if (channel === "email" && realEmail(s)) {
    if (!s.fromEmail) missing.push("from email address");
    missing.push(...missingCredentials(s.emailProvider as "smtp" | "resend"));
  }
  if (channel === "whatsapp" && whatsappEffective(s) === "cloud") missing.push(...missingCloudEnv());
  return missing;
}
/** Environment variables a provider needs that are not set. Names only, never values. */
export function missingCredentials(provider: "smtp" | "resend", env: NodeJS.ProcessEnv = process.env) {
  const need =
    provider === "resend" ? ["RESEND_API_KEY"] : ["STUDIO_SMTP_HOST", "STUDIO_SMTP_USER", "STUDIO_SMTP_PASS"];
  return need.filter((k) => !env[k]?.trim()).map((k) => k + " (server environment)");
}

/** Warm-up ramp: the daily email limit for each day since the first real send day. */
export const WARMUP_STEPS = [5, 8, 12, 18, 25, 35, 50, 70, 100];
export function warmupLimit(startDate: string, today: string) {
  if (!startDate) return WARMUP_STEPS[0];
  const day = Math.round(
    (Date.parse(today + "T00:00:00Z") - Date.parse(startDate + "T00:00:00Z")) / 86400000,
  );
  return WARMUP_STEPS[Math.min(Math.max(day, 0), WARMUP_STEPS.length - 1)];
}
/** Daily cap in force: the configured cap, lowered by the warm-up ramp while real email is on. */
export function dailyCap(channel: Channel, s = getSettings(), now = new Date()) {
  if (channel !== "email") return s.whatsappCap;
  if (!realEmail(s) || !s.warmup) return s.emailCap;
  return Math.min(s.emailCap, warmupLimit(s.warmupStart, zoned(now, s.timezone).date));
}

/** Calendar date and hour of an instant in a time zone. */
export function zoned(at: Date, timeZone: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour) + Number(p.minute) / 60,
  };
}
export const inWindow = (at: Date, s = getSettings()) => {
  const h = zoned(at, s.timezone).hour;
  return h >= s.windowStart && h < s.windowEnd;
};

/** Messages sent today (in the settings time zone) per channel. */
export function sentToday(now = new Date(), s = getSettings()) {
  const rows = db()
    .prepare(
      "SELECT channel,sent_at FROM messages WHERE status IN ('sent','replied') AND kind != 'reply' AND sent_at >= ?",
    )
    .all(new Date(now.getTime() - 36 * 3600000).toISOString()) as {
    channel: string;
    sent_at: string;
  }[];
  const today = zoned(now, s.timezone).date;
  const out: Record<Channel, number> = { email: 0, whatsapp: 0 };
  for (const r of rows)
    if (
      (r.channel === "email" || r.channel === "whatsapp") &&
      zoned(new Date(r.sent_at), s.timezone).date === today
    )
      out[r.channel]++;
  return out;
}
