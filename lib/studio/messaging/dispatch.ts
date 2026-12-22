import { db, get, save } from "../store";
import { log, type Lead } from "../model";
import { adapterFor, type Message, type SendContext } from "./adapter";
import { dailyCap, getSettings, inWindow, missingSettings, sentToday } from "./settings";
import { getMessage, type Ctx } from "./messages";
import { suppressedBy } from "./suppression";
import { activeShare } from "./vars";
import { unsubscribeUrl } from "./unsubscribe";
import { activity, logSend } from "./log";

export type GuardCode =
  | "not_sendable"
  | "not_due"
  | "suppressed"
  | "blocked"
  | "link_expired"
  | "capped"
  | "outside_window"
  | "settings_incomplete"
  | "invalid_recipient";
export type DispatchResult =
  | { ok: true; status: "sent"; providerId: string }
  | { ok: false; status: string; code: GuardCode | "adapter_error"; reason: string; retryable: boolean };

const stages: Lead["stage"][] = ["New", "Qualified", "Demo ready"];
const PITCH = /\/p\/([a-f0-9]{48})/g;

/** Builds the exact text and headers the adapter receives. */
export function envelope(m: Message, l: Lead, c: Ctx): SendContext {
  const s = getSettings();
  const url = unsubscribeUrl(c.origin, l.id);
  let text = m.body;
  const headers: Record<string, string> = {};
  if (m.channel === "email") {
    text += "\n\n--\n" + s.sender + "\n" + s.postalAddress;
    if (!m.body.includes(url)) text += "\nUnsubscribe: " + url;
    headers["List-Unsubscribe"] = `<${url}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }
  return {
    to: m.channel === "email" ? l.profile.email : l.profile.phone,
    subject: m.subject,
    text,
    sender: s.sender,
    postalAddress: s.postalAddress,
    unsubscribeUrl: url,
    headers,
  };
}

function block(
  m: Message,
  code: GuardCode,
  reason: string,
  retryable: boolean,
  next: { status: string; error?: string } | undefined,
  now: Date,
): DispatchResult {
  if (next)
    db()
      .prepare("UPDATE messages SET status=?,error=?,scheduled_at=CASE WHEN ?='cancelled' THEN NULL ELSE scheduled_at END WHERE id=? AND status IN ('approved','scheduled')")
      .run(next.status, next.error ?? reason, next.status, m.id);
  logSend("blocked", `${code} · ${reason}`, { leadId: m.lead_id, messageId: m.id, channel: m.channel }, now);
  return { ok: false, status: next?.status ?? m.status, code, reason, retryable };
}

/**
 * Sends one approved or scheduled message. Guards run in this order and the first failure stops
 * the send before any adapter is touched: suppressed, blocked, link expired, caps, send window,
 * settings complete (then the recipient check and the due time). Every decision is written to send_log.
 * `manual` is the owner pressing Send: it ignores a scheduled time that has not arrived yet.
 */
export async function dispatch(
  messageId: string,
  c: Ctx & { manual?: boolean },
): Promise<DispatchResult> {
  const now = c.now ?? new Date();
  let m: Message;
  try {
    m = getMessage(messageId);
  } catch {
    return { ok: false, status: "missing", code: "not_sendable", reason: "Message not found", retryable: false };
  }
  if (!["approved", "scheduled"].includes(m.status))
    return { ok: false, status: m.status, code: "not_sendable", reason: `A ${m.status} message cannot be sent. Approve a draft first.`, retryable: false };
  let l: Lead;
  try {
    l = get(m.lead_id);
  } catch {
    return block(m, "blocked", "The lead no longer exists", false, { status: "cancelled" }, now);
  }
  const s = getSettings();

  const hit = suppressedBy(l);
  if (hit) return block(m, "suppressed", `${hit.kind} ${hit.key} is on the suppression list`, false, { status: "cancelled" }, now);
  if (l.blocked) return block(m, "blocked", "The lead is marked do not contact", false, { status: "cancelled" }, now);

  const needsLink = m.kind === "first" || m.kind === "followup";
  const linked = [...m.body.matchAll(PITCH)].map((x) => x[1]);
  const share = activeShare(l, now.getTime());
  if ((needsLink && !share) || linked.some((t) => t !== share?.token))
    return block(m, "link_expired", "The private pitch link in this message is expired or revoked", false, { status: "failed" }, now);

  const used = sentToday(now, s)[m.channel];
  const cap = dailyCap(m.channel, s);
  if (used >= cap)
    return block(m, "capped", `Daily ${m.channel} cap reached (${used}/${cap})`, true, undefined, now);
  if (!inWindow(now, s))
    return block(m, "outside_window", `Outside the send window ${s.windowStart}:00–${s.windowEnd}:00 (${s.timezone})`, true, undefined, now);
  const missing = missingSettings(m.channel, s);
  if (missing.length)
    return block(m, "settings_incomplete", "Settings incomplete: " + missing.join(", "), true, undefined, now);

  const adapter = adapterFor(m.channel);
  const valid = adapter.validate(l);
  if (!valid.ok) return block(m, "invalid_recipient", valid.reason, false, { status: "failed", error: valid.reason }, now);
  if (!c.manual && m.scheduled_at && m.scheduled_at > now.toISOString())
    return block(m, "not_due", "Scheduled for " + m.scheduled_at, true, undefined, now);

  // claim the message so a second call cannot send it again
  const claim = db()
    .prepare("UPDATE messages SET status='sending',provider=? WHERE id=? AND status IN ('approved','scheduled')")
    .run(adapter.id, m.id);
  if (!claim.changes)
    return { ok: false, status: "sending", code: "not_sendable", reason: "Already being sent", retryable: false };
  try {
    const { providerId } = await adapter.send(m, envelope(m, l, c));
    db()
      .prepare("UPDATE messages SET status='sent',sent_at=?,provider_id=?,error=NULL WHERE id=?")
      .run(now.toISOString(), providerId, m.id);
    logSend("sent", `${adapter.id} · ${providerId}`, { leadId: l.id, messageId: m.id, channel: m.channel }, now);
    afterSend(l.id, m, now);
    return { ok: true, status: "sent", providerId };
  } catch (e) {
    const reason = e instanceof Error ? e.message.slice(0, 240) : "Send failed";
    db().prepare("UPDATE messages SET status='failed',error=? WHERE id=?").run(reason, m.id);
    logSend("failed", reason, { leadId: l.id, messageId: m.id, channel: m.channel }, now);
    return { ok: false, status: "failed", code: "adapter_error", reason, retryable: true };
  }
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
