import { z } from "zod";
import { db } from "../store";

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
export const messagingSettings = z
  .object({
    sender: z.string().trim().max(120).default(""),
    postalAddress: z.string().trim().max(300).default(""),
    emailCap: z.coerce.number().int().min(1).max(HARD_CAP).default(10),
    whatsappCap: z.coerce.number().int().min(1).max(HARD_CAP).default(10),
    windowStart: hour.default(9),
    windowEnd: hour.default(18),
    timezone: tz.default("UTC"),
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
export function saveSettings(input: unknown) {
  const s = messagingSettings.parse(input);
  db()
    .prepare(
      "INSERT INTO studio_settings(name,value) VALUES('messaging',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
    )
    .run(JSON.stringify(s));
  return getSettings();
}

export type Channel = "email" | "whatsapp";
/** What must be filled in before a channel may send. Empty means ready. */
export function missingSettings(channel: Channel, s = getSettings()) {
  const missing: string[] = [];
  if (!s.sender) missing.push("sender name");
  if (channel === "email" && !s.postalAddress) missing.push("postal address");
  return missing;
}
export const dailyCap = (channel: Channel, s = getSettings()) =>
  channel === "email" ? s.emailCap : s.whatsappCap;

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
