import { createHash } from "node:crypto";
import { db } from "../store";
import { cancelPending } from "./messages";
import { activity, logSend } from "./log";
import { addSuppression } from "./suppression";
import { getSettings, zoned, type MessagingSettings } from "./settings";

/** Email deliverability rules that only apply to a real provider (the mock never sleeps or counts domains). */

export const domainOf = (address: string) => address.split("@")[1]?.trim().toLowerCase() ?? "";

/** Emails already sent today (settings time zone) to one recipient domain. */
export function sentToDomainToday(domain: string, now = new Date(), s: MessagingSettings = getSettings()) {
  const rows = db()
    .prepare(
      "SELECT recipient,sent_at FROM messages WHERE channel='email' AND status IN ('sent','replied') AND recipient IS NOT NULL AND sent_at >= ?",
    )
    .all(new Date(now.getTime() - 36 * 3600000).toISOString()) as { recipient: string; sent_at: string }[];
  const today = zoned(now, s.timezone).date;
  return rows.filter(
    (r) => domainOf(r.recipient) === domain && zoned(new Date(r.sent_at), s.timezone).date === today,
  ).length;
}

/** Required pause before this message: a stable pseudo-random value between the two limits. */
export function spacingSeconds(messageId: string, s: MessagingSettings = getSettings()) {
  const h = createHash("sha1").update(messageId).digest().readUInt32BE(0) / 0xffffffff;
  return Math.round(s.spacingMin + h * (s.spacingMax - s.spacingMin));
}
/** Seconds still to wait before a real email may go out, or 0. */
export function spacingWait(messageId: string, now = new Date(), s: MessagingSettings = getSettings()) {
  const row = db()
    .prepare(
      "SELECT max(sent_at) at FROM messages WHERE channel='email' AND status IN ('sent','replied') AND provider IN ('email-smtp','email-resend')",
    )
    .get() as { at: string | null };
  if (!row.at) return 0;
  const gap = spacingSeconds(messageId, s);
  return Math.max(0, Math.ceil(gap - (now.getTime() - new Date(row.at).getTime()) / 1000));
}

export type BounceKind = "hard" | "soft";
export const SOFT_LIMIT = 3;
/**
 * Records a bounce. A hard bounce suppresses the address and cancels everything queued for it.
 * Repeated soft bounces (3 within 7 days) are treated as hard. Returns whether the address is now suppressed.
 */
export function recordBounce(
  input: { email: string; kind: BounceKind; detail?: string; messageId?: string | null; leadId?: string | null },
  now = new Date(),
) {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Error("Enter a valid email address");
  const detail = (input.detail ?? "").replace(/[\r\n]+/g, " ").slice(0, 300);
  const leads = db().prepare("SELECT id FROM leads_index WHERE lower(email)=?").all(email) as { id: string }[];
  const leadId = input.leadId ?? leads[0]?.id ?? null;
  db()
    .prepare("INSERT INTO bounces(ts,email,kind,detail,lead_id,message_id) VALUES(?,?,?,?,?,?)")
    .run(now.toISOString(), email, input.kind, detail, leadId, input.messageId ?? null);
  logSend("bounced", `${input.kind} bounce · ${email}${detail ? " · " + detail : ""}`, { leadId, messageId: input.messageId, channel: "email" }, now);
  const softs = (
    db()
      .prepare("SELECT count(*) n FROM bounces WHERE email=? AND kind='soft' AND ts >= ?")
      .get(email, new Date(now.getTime() - 7 * 86400000).toISOString()) as { n: number }
  ).n;
  const suppress = input.kind === "hard" || softs >= SOFT_LIMIT;
  if (!suppress) return { suppressed: false, cancelled: 0 };
  const reason = input.kind === "hard" ? "Hard bounce" : `${SOFT_LIMIT} soft bounces in 7 days`;
  addSuppression("email", email, reason, now);
  let cancelled = 0;
  for (const l of leads) {
    cancelled += cancelPending(l.id, reason, now);
    activity(l.id, "bounce", `${reason}: ${email}`, now);
  }
  if (input.messageId)
    db().prepare("UPDATE messages SET error=? WHERE id=? AND status IN ('sent','failed')").run(reason, input.messageId);
  return { suppressed: true, cancelled };
}

/** Bounce rate over the last 7 days of real email, for the warning on the dashboard and settings. */
export function bounceStats(now = new Date()) {
  const since = new Date(now.getTime() - 7 * 86400000).toISOString();
  const sent = (
    db()
      .prepare("SELECT count(*) n FROM messages WHERE channel='email' AND status IN ('sent','replied') AND provider IN ('email-smtp','email-resend') AND sent_at >= ?")
      .get(since) as { n: number }
  ).n;
  const hard = (
    db().prepare("SELECT count(*) n FROM bounces WHERE kind='hard' AND ts >= ?").get(since) as { n: number }
  ).n;
  return { sent, hard, rate: sent ? hard / sent : 0, spike: sent >= 5 && hard / sent >= 0.05 };
}
