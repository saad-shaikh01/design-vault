import { db, get, save } from "../store";
import { log, type Lead } from "../model";
import type { Message } from "./adapter";
import { activity, logSend } from "./log";

const stages: Lead["stage"][] = ["New", "Qualified", "Demo ready"];

/**
 * Bookkeeping for a message that really went out (adapter send or owner-confirmed WhatsApp):
 * message row, send_log, lead counters, stage, follow-up date and timeline.
 */
export function recordSent(
  m: Message,
  l: Lead,
  providerName: string,
  providerId: string,
  recipient: string | null,
  now: Date,
) {
  db()
    .prepare("UPDATE messages SET status='sent',sent_at=?,provider_id=?,error=NULL,recipient=? WHERE id=?")
    .run(now.toISOString(), providerId, recipient, m.id);
  logSend("sent", `${providerName} · ${providerId}`, { leadId: l.id, messageId: m.id, channel: m.channel }, now);
  afterSend(l.id, m, now);
}

/** Lead bookkeeping after a successful send: counters, stage, follow-up, timeline. */
function afterSend(leadId: string, m: Message, now: Date) {
  const l = get(leadId);
  l.sent++;
  l.channel = m.channel === "email" ? "Email" : "WhatsApp";
  if (stages.includes(l.stage)) l.stage = "Contacted";
  if (!l.follow) l.follow = new Date(now.getTime() + 3 * 86400000).toISOString().slice(0, 10);
  log(l, `${l.channel} sent · ${m.subject || m.body.slice(0, 80)}`);
  save(l);
  activity(leadId, "message", `${l.channel} message sent`, now);
}
