import { db } from "../store";
import { sentToday } from "../messaging/settings";
import { getNotifySettings, localNow, zone, type NotifySettings } from "./settings";
import { emit, deliverPending } from "./dispatcher";
import { scrub } from "./types";

type Names = { total: number; names: string[] };
export type Digest = {
  date: string;
  sent: { email: number; whatsapp: number; ready: number };
  followUps: Names;
  hot: Names;
  tasks: Names;
};
const row = <T>(sql: string, ...a: (string | number)[]) => db().prepare(sql).all(...a) as T[];
const n = (sql: string, ...a: (string | number)[]) => (db().prepare(sql).get(...a) as { n: number }).n;
const LIST = 5;

/**
 * What the digest contains, and nothing more: counts and up to five business names per list
 * (the owner's own list of leads), the task titles the owner wrote, and no emails, phone numbers or message text.
 */
export function buildDigest(now: Date, s: NotifySettings = getNotifySettings()): Digest {
  const date = localNow(now, s).date;
  const sent = sentToday(now);
  const stamp = now.toISOString();
  const fu = "next_action_at != '' AND next_action_at <= ? AND suppressed = 0";
  const hot = "score >= 70 AND sent = 0 AND suppressed = 0 AND stage IN ('New','Qualified','Demo ready')";
  const task = "done = 0 AND due_at IS NOT NULL AND due_at != '' AND due_at <= ? AND (id NOT LIKE 'seqmsg-%' OR EXISTS (SELECT 1 FROM messages sm WHERE 'seqmsg-' || sm.id = tasks.id AND sm.status IN ('draft','approved','scheduled')))";
  return {
    date,
    sent: {
      email: sent.email,
      whatsapp: sent.whatsapp,
      ready: n(
        "SELECT count(*) n FROM messages m WHERE m.status IN ('approved','scheduled') AND (m.scheduled_at IS NULL OR m.scheduled_at <= ?) AND NOT (m.sequence_id IS NOT NULL AND m.channel='whatsapp')",
        stamp,
      ),
    },
    followUps: {
      total: n(`SELECT count(*) n FROM leads_index WHERE ${fu}`, date),
      names: row<{ name: string }>(`SELECT name FROM leads_index WHERE ${fu} ORDER BY next_action_at,id LIMIT ${LIST}`, date).map((r) => r.name),
    },
    hot: {
      total: n(`SELECT count(*) n FROM leads_index WHERE ${hot}`),
      names: row<{ name: string }>(`SELECT name FROM leads_index WHERE ${hot} ORDER BY score DESC,id LIMIT ${LIST}`).map((r) => r.name),
    },
    tasks: {
      total: n(`SELECT count(*) n FROM tasks WHERE ${task}`, date),
      names: row<{ title: string }>(`SELECT title FROM tasks WHERE ${task} ORDER BY due_at,rowid LIMIT ${LIST}`, date).map((r) => r.title),
    },
  };
}
const more = (l: Names) => (l.total > l.names.length ? ` (+${l.total - l.names.length} more)` : "");
const list = (label: string, l: Names) => `${label}: ${l.total}${l.names.length ? " — " + l.names.join(", ") + more(l) : ""}`;
/** Plain text for the in-app centre, email and Telegram. Scrubbed again so a pasted number in a name cannot leak. */
export function digestText(d: Digest) {
  const sent = d.sent.email + d.sent.whatsapp;
  return scrub(
    [
      `Sent today: ${sent} (${d.sent.email} email, ${d.sent.whatsapp} WhatsApp). Ready to send: ${d.sent.ready}.`,
      list("Follow-ups due", d.followUps),
      list("Hot leads not yet contacted", d.hot),
      list("Tasks due", d.tasks),
    ].join(" · "),
    900,
  );
}

const get = (k: string) => (db().prepare("SELECT value FROM studio_settings WHERE name=?").get(k) as { value: string } | undefined)?.value ?? "";
const put = (k: string, v: string) =>
  db().prepare("INSERT INTO studio_settings(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").run(k, v);
export const lastDigestDate = () => get("notify_last_digest");

/**
 * Called by the worker every tick. Sends today's digest once, at or after the chosen local time,
 * in the notification time zone (so a worker that was down at 08:00 catches up the same day, and never repeats it).
 * The digest only uses the channels chosen for it; external ones are still held during quiet hours.
 */
export function runDigest(now = new Date(), s: NotifySettings = getNotifySettings()) {
  if (!s.digest.enabled) return { sent: false as const, reason: "off" };
  const local = localNow(now, s);
  const at = Number(s.digest.time.slice(0, 2)) * 60 + Number(s.digest.time.slice(3));
  if (local.minutes < at) return { sent: false as const, reason: "not yet" };
  if (lastDigestDate() === local.date) return { sent: false as const, reason: "already sent" };
  put("notify_last_digest", local.date);
  return { sent: true as const, alert: sendDigest(now, s, "scheduled") };
}
/** "Send digest now" from the owner: same content, any time, as often as asked. */
export function sendDigest(now: Date, s: NotifySettings = getNotifySettings(), mode: "scheduled" | "manual" = "manual") {
  const d = buildDigest(now, s);
  const flags = s.digest.channels;
  // the digest has its own channel switches; the per-type matrix for "digest" is the same setting seen from the other side
  const merged: NotifySettings = { ...s, types: { ...s.types, digest: { ...flags } } };
  const a = emit(
    { type: "digest", body: digestText(d), link: "/studio", dedupeKey: mode === "scheduled" ? `digest:${d.date}` : `digest:${d.date}:manual:${now.getTime()}`, now },
    merged,
  );
  if (a) void deliverPending(now).catch(() => {});
  return a;
}
export { zone };
