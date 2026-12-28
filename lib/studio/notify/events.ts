import { db } from "../store";
import { getNotifySettings, localNow } from "./settings";
import { notify, emit, deliverPending } from "./dispatcher";
import { runDigest } from "./digest";
import { scrub } from "./types";

const nameOf = (leadId: string | null | undefined) => {
  try {
    const r = leadId ? (db().prepare("SELECT name FROM leads_index WHERE id=?").get(leadId) as { name: string } | undefined) : undefined;
    return r?.name || "A lead";
  } catch {
    return "A lead";
  }
};
const today = (now: Date) => localNow(now, getNotifySettings()).date;
const BOT = /bot|crawl|spider|preview|facebookexternalhit|slackbot|whatsapp|telegram|curl|wget|headless|monitor|lighthouse/i;

/** The pitch link was opened. Skips obvious link-preview bots; one alert per lead per hour. Counts are opens, not people. */
export function notifyPitchOpened(leadId: string, userAgent = "", now = new Date()) {
  if (BOT.test(userAgent) && !/HeadlessChrome/.test(userAgent)) return null;
  return notify({
    type: "pitch_opened",
    leadId,
    body: `${nameOf(leadId)} opened their pitch link. This counts opens, not unique people.`,
    dedupeKey: `pitch_opened:${leadId}:${Math.floor(now.getTime() / 3_600_000)}`,
    now,
  });
}
export function notifyReply(leadId: string, channel: string, messageId: string, now = new Date()) {
  return notify({
    type: "reply_logged",
    leadId,
    body: `${nameOf(leadId)} replied by ${channel}. Open the inbox to read it.`,
    link: "/studio/inbox",
    dedupeKey: `reply_logged:${messageId}`,
    now,
  });
}
export function notifySendFailed(leadId: string, messageId: string, channel: string, reason: string, now = new Date()) {
  return notify({
    type: "send_failed",
    leadId,
    body: `A ${channel} message to ${nameOf(leadId)} did not send: ${reason}`,
    link: "/studio/outbox",
    dedupeKey: `send_failed:${messageId}`,
    now,
  });
}
export function notifyCapReached(channel: string, detail: string, now = new Date()) {
  return notify({
    type: "cap_reached",
    body: `${detail}. The rest wait until the next day.`,
    link: "/studio/outbox",
    dedupeKey: `cap_reached:${channel}:${today(now)}`,
    now,
  });
}

const seen = () => {
  try {
    return JSON.parse((db().prepare("SELECT value FROM studio_settings WHERE name='notify_followup_seen'").get() as { value: string } | undefined)?.value ?? "{}") as { date?: string; ids?: string[] };
  } catch {
    return {};
  }
};
/**
 * Alerts for follow-ups that are due today or overdue. Each lead is announced once per day;
 * when more than three are new at once they are announced as one alert instead of a flood.
 */
export function scanFollowUps(now = new Date()) {
  const s = getNotifySettings();
  if (!s.types.follow_up_due.app && !s.types.follow_up_due.email && !s.types.follow_up_due.telegram && !s.types.follow_up_due.browser) return 0;
  const date = localNow(now, s).date;
  const prev = seen();
  const done = new Set(prev.date === date ? prev.ids : []);
  const due = db()
    .prepare("SELECT id,name,next_action_at FROM leads_index WHERE next_action_at != '' AND next_action_at <= ? AND suppressed = 0 ORDER BY next_action_at,id LIMIT 500")
    .all(date) as { id: string; name: string; next_action_at: string }[];
  const fresh = due.filter((l) => !done.has(l.id));
  if (!fresh.length) return 0;
  if (fresh.length > 3) {
    emit(
      {
        type: "follow_up_due",
        body: `${fresh.length} follow-ups are due or overdue, starting with ${scrub(fresh[0].name, 60)}.`,
        link: "/studio/leads?due=overdue,today&sort=next:asc",
        dedupeKey: `follow_up_due:batch:${date}:${done.size}`,
        now,
      },
      s,
    );
  } else
    for (const l of fresh)
      emit({ type: "follow_up_due", leadId: l.id, body: `${l.name} · follow-up ${l.next_action_at < date ? "overdue since" : "due"} ${l.next_action_at}`, dedupeKey: `follow_up_due:${l.id}:${date}`, now }, s);
  fresh.forEach((l) => done.add(l.id));
  db()
    .prepare("INSERT INTO studio_settings(name,value) VALUES('notify_followup_seen',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify({ date, ids: [...done] }));
  return fresh.length;
}

/** One worker pass: follow-up alerts, the scheduled digest, then delivery. Never throws. */
export async function notifyTick(now = new Date()) {
  const out = { followUps: 0, digest: false, sent: 0, held: 0 };
  try {
    out.followUps = scanFollowUps(now);
  } catch {}
  try {
    out.digest = runDigest(now).sent;
  } catch {}
  try {
    const r = await deliverPending(now);
    out.sent = r.sent;
    out.held = r.held;
  } catch {}
  return out;
}
