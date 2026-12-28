import { randomUUID } from "node:crypto";
import { db } from "../store";
import { getNotifySettings, inQuiet, localNow, channelsFor, type NotifySettings } from "./settings";
import { TITLES, scrub, type Alert, type NotifyType } from "./types";
import { transportFor, type ExternalChannel } from "./transports";

const HOUR = 3_600_000;
/** A held alert that waited longer than this for quiet hours to end is dropped as stale. */
export const STALE_MS = 12 * HOUR;
const MAX_ATTEMPTS = 3;

export type EmitInput = {
  type: NotifyType;
  body: string;
  leadId?: string | null;
  /** the same key is stored once (retries, repeated opens, the same day's cap) */
  dedupeKey?: string;
  link?: string;
  now?: Date;
};
export type NotificationRow = {
  id: string;
  ts: string;
  type: NotifyType;
  title: string;
  body: string;
  lead_id: string | null;
  link: string;
  read_at: string | null;
};

/**
 * Stores the alert (the in-app centre is the record) and queues one delivery per switched-on outside channel.
 * Synchronous and cheap; delivery happens in deliverPending. Returns null when nothing is switched on or the key repeats.
 */
export function emit(i: EmitInput, s: NotifySettings = getNotifySettings()): Alert | null {
  const flags = s.types[i.type];
  const channels = channelsFor(s, i.type);
  if (!channels.length) return null;
  const now = i.now ?? new Date();
  const id = randomUUID();
  const title = TITLES[i.type];
  const body = scrub(i.body);
  const link = i.link ?? (i.leadId ? `/studio/leads/${i.leadId}` : "/studio");
  const r = db()
    .prepare(
      "INSERT OR IGNORE INTO notifications(id,ts,type,title,body,lead_id,link,in_app,read_at,dedupe_key) VALUES(?,?,?,?,?,?,?,?,?,?)",
    )
    .run(id, now.toISOString(), i.type, title, body, i.leadId ?? null, link, flags.app ? 1 : 0, flags.app ? null : now.toISOString(), i.dedupeKey ?? null);
  if (!r.changes) return null;
  const add = db().prepare("INSERT INTO notification_deliveries(notification_id,channel,status,attempts,ts) VALUES(?,?,'pending',0,?)");
  for (const c of channels) if (c !== "app") add.run(id, c, now.toISOString());
  return { id, type: i.type, title, body, leadId: i.leadId ?? null, link };
}

const timer = (fn: () => void) => {
  const t = setTimeout(fn, 0);
  t.unref?.();
};
/**
 * The call sites in the app use this: it never throws and never waits. A notification failure
 * must not block a send, a reply or a page load. Delivery runs shortly afterwards.
 */
export function notify(i: EmitInput): Alert | null {
  try {
    const a = emit(i);
    if (a) timer(() => void deliverPending(i.now ?? new Date()).catch(() => {}));
    return a;
  } catch {
    return null;
  }
}

type Pending = { did: number; channel: string; attempts: number; dts: string } & NotificationRow;
const pendingSql = `SELECT d.id did,d.channel,d.attempts,d.ts dts,n.id,n.ts,n.type,n.title,n.body,n.lead_id,n.link,n.read_at
  FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id
  WHERE d.status='pending' AND d.channel IN ('email','telegram') ORDER BY d.id LIMIT 50`;
const alertOf = (r: NotificationRow): Alert => ({ id: r.id, type: r.type, title: r.title, body: r.body, leadId: r.lead_id, link: r.link });

export type DeliverResult = { sent: number; failed: number; held: number; skipped: number; expired: number };
/**
 * Sends pending email and Telegram alerts. Held (not lost) during quiet hours, dropped when stale,
 * retried up to three times, never throws. Safe to run from the app and the worker at once: each row is claimed first.
 */
export async function deliverPending(now = new Date()): Promise<DeliverResult> {
  const r: DeliverResult = { sent: 0, failed: 0, held: 0, skipped: 0, expired: 0 };
  let s: NotifySettings;
  try {
    s = getNotifySettings();
    // a delivery claimed by a process that died is not retried: an unknown outcome could mean a duplicate alert
    db()
      .prepare("UPDATE notification_deliveries SET status='failed',error='Interrupted before it finished' WHERE status='sending' AND ts < ?")
      .run(new Date(now.getTime() - 10 * 60_000).toISOString());
  } catch {
    return r;
  }
  const quiet = inQuiet(now, s);
  const mark = (id: number, status: string, error: string | null = null, attempts?: number) =>
    db().prepare("UPDATE notification_deliveries SET status=?,error=?,ts=?,attempts=COALESCE(?,attempts) WHERE id=?").run(status, error, now.toISOString(), attempts ?? null, id);
  let rows: Pending[] = [];
  try {
    rows = db().prepare(pendingSql).all() as Pending[];
  } catch {
    return r;
  }
  for (const p of rows) {
    try {
      const age = now.getTime() - new Date(p.ts).getTime();
      if (age > STALE_MS) {
        mark(p.did, "expired", "Too old to send after quiet hours");
        r.expired++;
        continue;
      }
      if (quiet) {
        r.held++;
        continue;
      }
      const channel = p.channel as ExternalChannel;
      const t = transportFor(channel);
      const why = t.ready(s);
      if (why) {
        mark(p.did, "skipped", why);
        r.skipped++;
        continue;
      }
      const claim = db().prepare("UPDATE notification_deliveries SET status='sending',ts=? WHERE id=? AND status='pending'").run(now.toISOString(), p.did);
      if (!claim.changes) continue;
      try {
        await t.send(alertOf(p), s);
        mark(p.did, "sent", null, p.attempts + 1);
        r.sent++;
      } catch (e) {
        const n = p.attempts + 1;
        const msg = scrub(e instanceof Error ? e.message : "Delivery failed", 200);
        mark(p.did, n >= MAX_ATTEMPTS ? "failed" : "pending", msg, n);
        r.failed++;
      }
    } catch {
      // one bad row never stops the others
    }
  }
  return r;
}

/** Browser alerts waiting for an open Studio tab. They are handed over once, and dropped if no tab fetched them within 10 minutes or during quiet hours. */
export function browserFeed(now = new Date(), limit = 5): Alert[] {
  try {
    const s = getNotifySettings();
    db()
      .prepare("UPDATE notification_deliveries SET status='expired',error='No open tab', ts=? WHERE channel='browser' AND status='pending' AND ts < ?")
      .run(now.toISOString(), new Date(now.getTime() - 10 * 60_000).toISOString());
    if (inQuiet(now, s)) return [];
    const rows = db()
      .prepare(
        `SELECT d.id did,n.id,n.ts,n.type,n.title,n.body,n.lead_id,n.link,n.read_at FROM notification_deliveries d
         JOIN notifications n ON n.id=d.notification_id WHERE d.channel='browser' AND d.status='pending' ORDER BY d.id LIMIT ?`,
      )
      .all(limit) as (NotificationRow & { did: number })[];
    const done = db().prepare("UPDATE notification_deliveries SET status='sent',attempts=attempts+1,ts=? WHERE id=? AND status='pending'");
    return rows.filter((x) => done.run(now.toISOString(), x.did).changes).map(alertOf);
  } catch {
    return [];
  }
}

/** Centre queries */
export function listNotifications(opts: { unread?: boolean; limit?: number } = {}) {
  const limit = Math.min(200, Math.max(1, opts.limit ?? 50));
  return db()
    .prepare(`SELECT id,ts,type,title,body,lead_id,link,read_at FROM notifications WHERE in_app=1 ${opts.unread ? "AND read_at IS NULL" : ""} ORDER BY ts DESC,rowid DESC LIMIT ${limit}`)
    .all() as NotificationRow[];
}
export const unreadCount = () => (db().prepare("SELECT count(*) n FROM notifications WHERE in_app=1 AND read_at IS NULL").get() as { n: number }).n;
export function setRead(ids: string[] | "all", read: boolean, now = new Date()) {
  const when = read ? now.toISOString() : null;
  if (ids === "all") return db().prepare("UPDATE notifications SET read_at=? WHERE in_app=1 AND (read_at IS NULL)=?").run(when, read ? 1 : 0).changes;
  const up = db().prepare("UPDATE notifications SET read_at=? WHERE id=? AND in_app=1");
  let n = 0;
  for (const id of ids.slice(0, 200)) n += Number(up.run(when, String(id)).changes);
  return n;
}
export const deliveryReport = (notificationId: string) =>
  db().prepare("SELECT channel,status,attempts,error FROM notification_deliveries WHERE notification_id=? ORDER BY id").all(notificationId) as {
    channel: string;
    status: string;
    attempts: number;
    error: string | null;
  }[];
export { localNow };
