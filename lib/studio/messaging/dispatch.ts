import { db, get } from "../store";
import type { Lead } from "../model";
import { adapterFor, SendError, type Message, type SendContext } from "./adapter";
import { cleanHeader, fromHeader, htmlFromText } from "./email";
import { domainOf, recordBounce, sentToDomainToday, spacingWait } from "./compliance";
import { dailyCap, getSettings, inWindow, missingSettings, sentToday } from "./settings";
import { getMessage, type Ctx } from "./messages";
import { suppressedBy } from "./suppression";
import { activeShare } from "./vars";
import { unsubscribeUrl } from "./unsubscribe";
import { logSend } from "./log";
import { recordSent } from "./record";
import { assistedLink, cloudGate } from "./whatsapp-flow";
import { normalisePhone } from "./whatsapp";
import { notifyCapReached, notifySendFailed } from "../notify/events";
import { extraFooter, quietBlock } from "../compliance/rules";

export type GuardCode =
  | "not_sendable"
  | "not_due"
  | "suppressed"
  | "blocked"
  | "link_expired"
  | "capped"
  | "domain_capped"
  | "too_soon"
  | "outside_window"
  | "quiet_hours"
  | "settings_incomplete"
  | "invalid_recipient"
  | "opt_in_required"
  | "template_missing";
export type DispatchResult =
  | { ok: true; status: "sent"; providerId: string }
  /** Assisted WhatsApp: every guard passed; the owner opens the link, presses Send in WhatsApp, then confirms. */
  | { ok: true; status: "awaiting_confirmation"; providerId?: undefined; url: string; to: string; truncated: boolean; text: string }
  | { ok: false; status: string; code: GuardCode | "adapter_error"; reason: string; retryable: boolean };

/** RFC 5322 Message-ID (without the angle brackets) Studio gives to an outgoing email. */
export const rfcIdFor = (messageId: string, fromEmail: string) =>
  `studio.${messageId}@${fromEmail.split("@")[1]?.toLowerCase().replace(/[^a-z0-9.-]/g, "") || "studio.local"}`;

/** In-Reply-To and References for an answer to an inbound message, so mail clients keep one conversation. */
function replyHeaders(messageId: string): Record<string, string> | null {
  const row = db().prepare("SELECT parent_id FROM messages WHERE id=?").get(messageId) as { parent_id: string | null } | undefined;
  if (!row?.parent_id) return null;
  const inbound = db().prepare("SELECT rfc_id,in_reply_to FROM messages WHERE id=? AND kind='reply'").get(row.parent_id) as { rfc_id: string | null; in_reply_to: string | null } | undefined;
  if (!inbound?.rfc_id) return null;
  const refs = [inbound.in_reply_to, inbound.rfc_id].filter(Boolean).map((x) => `<${String(x).replace(/[<>\s]/g, "")}>`);
  return { "In-Reply-To": `<${inbound.rfc_id.replace(/[<>\s]/g, "")}>`, References: refs.join(" ") };
}

const PITCH = /\/p\/([a-f0-9]{48})/g;

/** Builds the exact text and headers the adapter receives. */
export function envelope(m: Message, l: Lead, c: Ctx, whatsapp?: SendContext["whatsapp"]): SendContext {
  const s = getSettings();
  const url = unsubscribeUrl(c.origin, l.id);
  let text = m.body;
  const headers: Record<string, string> = {};
  if (m.channel === "email") {
    text += "\n\n--\n" + s.sender + "\n" + s.postalAddress;
    if (!m.body.includes(url)) text += "\nUnsubscribe: " + url;
    const footer = extraFooter(l);
    if (footer) text += "\n" + footer;
    headers["List-Unsubscribe"] = s.fromEmail
      ? `<${url}>, <mailto:${s.fromEmail}?subject=unsubscribe>`
      : `<${url}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
    // our own Message-ID, so a reply that quotes it can be matched to this message (P7)
    headers["Message-ID"] = `<${rfcIdFor(m.id, s.fromEmail)}>`;
    const thread = replyHeaders(m.id);
    if (thread) Object.assign(headers, thread);
  }
  const email = m.channel === "email";
  return {
    to: email ? l.profile.email.trim() : waTo(l, s.defaultCountry),
    subject: email ? cleanHeader(m.subject) : m.subject,
    ...(email && {
      html: htmlFromText(text),
      from: s.fromEmail ? fromHeader(s.sender, s.fromEmail) : undefined,
      replyTo: s.replyTo || undefined,
    }),
    ...(whatsapp && { whatsapp }),
    text,
    sender: s.sender,
    postalAddress: s.postalAddress,
    unsubscribeUrl: url,
    headers,
  };
}

const ctxDigits = (l: Lead, country: string) => {
  const p = normalisePhone(l.profile.phone, country);
  return p.ok ? p.digits : null;
};
const waTo = (l: Lead, country: string) => {
  const p = normalisePhone(l.profile.phone, country);
  return p.ok ? p.e164 : l.profile.phone;
};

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
  // owner alerts never block or change the send decision (notify swallows its own errors)
  if (code === "capped") notifyCapReached(m.channel, reason, now);
  else if (next?.status === "failed") notifySendFailed(m.lead_id, m.id, m.channel, reason, now);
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

  const adapter = adapterFor(m.channel);
  const email = m.channel === "email";
  const real = email && adapter.id !== "mock";
  const used = sentToday(now, s)[m.channel];
  const cap = dailyCap(m.channel, s, now);
  if (used >= cap) {
    const ramp = real && cap < s.emailCap ? " (warm-up limit)" : "";
    return block(m, "capped", `Daily ${m.channel} cap reached (${used}/${cap})${ramp}`, true, undefined, now);
  }
  if (real) {
    const domain = domainOf(l.profile.email);
    const n = sentToDomainToday(domain, now, s);
    if (n >= s.domainCap)
      return block(m, "domain_capped", `Daily limit for ${domain} reached (${n}/${s.domainCap})`, true, undefined, now);
  }
  if (!inWindow(now, s))
    return block(m, "outside_window", `Outside the send window ${s.windowStart}:00–${s.windowEnd}:00 (${s.timezone})`, true, undefined, now);
  const quiet = quietBlock(l, now);
  if (quiet) return block(m, "quiet_hours", quiet, true, undefined, now);
  const missing = missingSettings(m.channel, s);
  if (missing.length)
    return block(m, "settings_incomplete", "Settings incomplete: " + missing.join(", "), true, undefined, now);

  const valid = adapter.validate(l);
  if (!valid.ok) return block(m, "invalid_recipient", valid.reason, false, { status: "failed", error: valid.reason }, now);
  if (!c.manual && m.scheduled_at && m.scheduled_at > now.toISOString())
    return block(m, "not_due", "Scheduled for " + m.scheduled_at, true, undefined, now);
  let content: SendContext["whatsapp"];
  if (adapter.id === "whatsapp-cloud") {
    const g = cloudGate(m, l, c, s);
    if (!g.ok) return block(m, g.code, g.reason, false, undefined, now);
    content = g.content;
  }
  if (adapter.verify) {
    const v = await adapter.verify(l);
    if (!v.ok) {
      const next = v.retryable ? undefined : { status: "failed", error: v.reason };
      return block(m, "invalid_recipient", v.reason, !!v.retryable, next, now);
    }
  }
  if (real) {
    const wait = spacingWait(m.id, now, s);
    if (wait > 0)
      return block(m, "too_soon", `Spacing between emails: try again in ${wait} s`, true, undefined, now);
  }

  if (adapter.id === "whatsapp-assisted") {
    // Studio never sends in assisted mode: hand the owner a wa.me link and wait for "Mark as sent"
    const link = assistedLink(m, l, s);
    logSend("wa_link", "wa.me link prepared" + (link.truncated ? " (text shortened)" : ""), { leadId: l.id, messageId: m.id, channel: m.channel }, now);
    return { ok: true, status: "awaiting_confirmation", url: link.url, to: link.to, truncated: link.truncated, text: link.text };
  }

  // claim the message so a second call cannot send it again
  const claim = db()
    .prepare("UPDATE messages SET status='sending',provider=?,claimed_at=? WHERE id=? AND status IN ('approved','scheduled')")
    .run(adapter.id, now.toISOString(), m.id);
  if (!claim.changes)
    return { ok: false, status: "sending", code: "not_sendable", reason: "Already being sent", retryable: false };
  try {
    const env = envelope(m, l, c, content);
    if (email) db().prepare("UPDATE messages SET rfc_id=? WHERE id=?").run(rfcIdFor(m.id, s.fromEmail), m.id);
    const { providerId } = await adapter.send(m, env);
    recordSent(m, l, adapter.id, providerId, email ? l.profile.email.trim().toLowerCase() : m.channel === "whatsapp" ? ctxDigits(l, s.defaultCountry) : null, now);

    return { ok: true, status: "sent", providerId };
  } catch (e) {
    const reason = e instanceof Error ? e.message.slice(0, 240) : "Send failed";
    db().prepare("UPDATE messages SET status='failed',error=? WHERE id=?").run(reason, m.id);
    logSend("failed", reason, { leadId: l.id, messageId: m.id, channel: m.channel }, now);
    notifySendFailed(l.id, m.id, m.channel, reason, now);
    const permanent = e instanceof SendError && e.permanent;
    // the provider refused the address for good: suppress it so it is never tried again
    if (permanent && email)
      recordBounce({ email: l.profile.email, kind: "hard", detail: reason, messageId: m.id, leadId: l.id }, now);
    return { ok: false, status: "failed", code: "adapter_error", reason, retryable: !permanent };
  }
}

