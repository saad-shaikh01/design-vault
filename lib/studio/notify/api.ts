import { z } from "zod";
import { getNotifySettings, saveNotifySettings, inQuiet, zone } from "./settings";
import { browserFeed, listNotifications, setRead, unreadCount } from "./dispatcher";
import { buildDigest, digestText, lastDigestDate, sendDigest } from "./digest";
import { realEmail, getSettings } from "../messaging/settings";

export function state(now = new Date()) {
  const s = getNotifySettings();
  return {
    items: listNotifications({ limit: 100 }),
    unread: unreadCount(),
    settings: s,
    timezone: zone(s),
    quiet: inQuiet(now, s),
    capabilities: {
      telegramToken: !!process.env.TELEGRAM_BOT_TOKEN,
      emailMode: realEmail(getSettings()) ? "live" : "mock",
    },
    lastDigest: lastDigestDate(),
    digestPreview: digestText(buildDigest(now, s)),
  };
}
const ids = z.object({ ids: z.array(z.string().max(80)).max(200).or(z.literal("all")) });
export function act(raw: unknown, now = new Date()) {
  const b = (raw && typeof raw === "object" ? raw : {}) as { op?: string };
  switch (b.op) {
    case "read":
    case "unread": {
      const { ids: which } = ids.parse(raw);
      setRead(which, b.op === "read", now);
      return state(now);
    }
    case "settings": {
      saveNotifySettings((raw as { settings?: unknown }).settings);
      return state(now);
    }
    case "digest-now": {
      sendDigest(now);
      return state(now);
    }
    default:
      throw Error("Unknown action");
  }
}
/** Alerts for an open tab to show with the browser Notification API (handed over once). */
export const feed = (now = new Date()) => ({ unread: unreadCount(), alerts: browserFeed(now) });
export const count = () => ({ unread: unreadCount() });
