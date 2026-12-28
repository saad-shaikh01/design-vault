import { z } from "zod";
import { db } from "../store";
import { getSettings as messaging, zoned } from "../messaging/settings";
import { CHANNELS, type NotifyChannel, type NotifyType } from "./types";

const tz = z.string().trim().max(64).refine((v) => {
  if (!v) return true;
  try {
    new Intl.DateTimeFormat("en", { timeZone: v });
    return true;
  } catch {
    return false;
  }
}, "Unknown time zone");
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time such as 08:30");
const channelFlags = z.object({
  app: z.boolean().default(true),
  email: z.boolean().default(false),
  telegram: z.boolean().default(false),
  browser: z.boolean().default(false),
});
const flags = () => channelFlags.prefault({});
const typeMap = z.object({
  pitch_opened: flags(),
  reply_logged: flags(),
  follow_up_due: flags(),
  send_failed: flags(),
  cap_reached: flags(),
  digest: flags(),
});
export const notifySettings = z.object({
  /** empty = use the sending time zone from messaging settings */
  timezone: tz.default(""),
  quietEnabled: z.boolean().default(false),
  quietStart: clock.default("21:00"),
  quietEnd: clock.default("08:00"),
  /** the owner's own address for alerts (never a lead) */
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .regex(/^$|^[^\s@<>,;"()]+@[^\s@<>,;"()]+\.[a-z]{2,}$/, "Enter a valid email address")
    .default(""),
  /** Telegram chat id or @channel. The bot token is only ever read from TELEGRAM_BOT_TOKEN. */
  telegramChatId: z
    .string()
    .trim()
    .regex(/^$|^-?\d{1,20}$|^@[A-Za-z0-9_]{5,32}$/, "Use a numeric chat id such as 123456789")
    .default(""),
  types: typeMap.prefault({} as never),
  digest: z
    .object({
      enabled: z.boolean().default(false),
      time: clock.default("08:00"),
      channels: channelFlags.prefault({}),
    })
    .prefault({}),
});
export type NotifySettings = z.output<typeof notifySettings>;

export function getNotifySettings(): NotifySettings {
  const row = db().prepare("SELECT value FROM studio_settings WHERE name='notify'").get() as { value: string } | undefined;
  let saved: unknown = {};
  try {
    saved = row ? JSON.parse(row.value) : {};
  } catch {
    saved = {};
  }
  const p = notifySettings.safeParse(saved);
  return p.success ? p.data : notifySettings.parse({});
}
export function saveNotifySettings(input: unknown) {
  const before = getNotifySettings();
  const patch = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const s = notifySettings.parse({ ...before, ...patch });
  db()
    .prepare("INSERT INTO studio_settings(name,value) VALUES('notify',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify(s));
  return getNotifySettings();
}
export const zone = (s: NotifySettings) => s.timezone || messaging().timezone || "UTC";
const minutes = (c: string) => Number(c.slice(0, 2)) * 60 + Number(c.slice(3));
/** Local clock minutes (0–1439) and date in the notification time zone. */
export function localNow(now: Date, s: NotifySettings) {
  const z = zoned(now, zone(s));
  return { date: z.date, minutes: Math.round(z.hour * 60) };
}
/** True while quiet hours are on and the local time is inside them (the span may cross midnight). */
export function inQuiet(now: Date, s: NotifySettings) {
  if (!s.quietEnabled) return false;
  const a = minutes(s.quietStart);
  const b = minutes(s.quietEnd);
  if (a === b) return false;
  const m = localNow(now, s).minutes;
  return a < b ? m >= a && m < b : m >= a || m < b;
}
/** Which channels a type is switched on for. */
export const channelsFor = (s: NotifySettings, type: NotifyType): NotifyChannel[] =>
  CHANNELS.filter((c) => s.types[type][c]);
