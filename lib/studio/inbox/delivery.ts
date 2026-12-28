import { db, get, save, transaction } from "../store";
import { activity, logSend } from "../messaging/log";
import { recordBounce } from "../messaging/compliance";
import { addSuppression } from "../messaging/suppression";
import { suppressLead } from "../messaging/optout";
import { addressOf, cleanLine } from "./clean";
import type { InboundEmail } from "./parse";

/** Delivery states in the order they can only move forward: a late "delivered" never hides a bounce. */
export type DeliveryState = "sent" | "delayed" | "delivered" | "read" | "failed" | "bounced" | "complained";
const ORDER: DeliveryState[] = ["sent", "delayed", "delivered", "read", "failed", "bounced", "complained"];

export type DeliveryEvent = {
  /** The provider's id for the message (Resend email id, WhatsApp wamid). */
  providerId: string;
  state: DeliveryState;
  at?: Date;
  detail?: string;
  /** For a bounce: permanent addresses are suppressed, temporary ones are counted. */
  bounce?: "hard" | "soft";
};

type Row = { id: string; lead_id: string; channel: string; recipient: string | null; delivery: string | null };

/** Applies one provider event to the message it belongs to. Unknown ids are ignored (they are not ours). */
export function applyDelivery(e: DeliveryEvent, now = new Date()): { matched: boolean; suppressed: boolean } {
  const m = db()
    .prepare("SELECT id,lead_id,channel,recipient,delivery FROM messages WHERE provider_id=? AND kind!='reply' ORDER BY created_at DESC LIMIT 1")
    .get(e.providerId) as Row | undefined;
  if (!m) return { matched: false, suppressed: false };
  const at = (e.at && !Number.isNaN(e.at.getTime()) ? e.at : now).toISOString();
  const detail = cleanLine(e.detail ?? "", 300);
  return transaction(() => {
    const cur = m.delivery ? ORDER.indexOf(m.delivery as DeliveryState) : -1;
    if (ORDER.indexOf(e.state) >= cur)
      db().prepare("UPDATE messages SET delivery=?,delivery_at=? WHERE id=?").run(e.state, at, m.id);
    logSend(`delivery_${e.state}`, detail || e.state, { leadId: m.lead_id, messageId: m.id, channel: m.channel }, now);
    let suppressed = false;
    if (e.state === "bounced" && m.recipient)
      suppressed = recordBounce({ email: m.recipient, kind: e.bounce ?? "hard", detail, messageId: m.id, leadId: m.lead_id }, now).suppressed;
    else if (e.state === "complained") {
      // a spam complaint is the strongest opt-out there is
      if (m.recipient) addSuppression("email", m.recipient, "Spam complaint", now);
      try {
        const l = get(m.lead_id);
        suppressLead(l, "Spam complaint", now);
        save(l);
      } catch {
        // lead deleted
      }
      suppressed = true;
    } else if (e.state === "failed" && detail)
      db().prepare("UPDATE messages SET error=? WHERE id=? AND (error IS NULL OR error='')").run(detail, m.id);
    if (e.state === "bounced" || e.state === "complained" || e.state === "failed")
      activity(m.lead_id, "delivery", `${m.channel === "email" ? "Email" : "WhatsApp"} ${e.state}${detail ? " · " + detail : ""}`, now);
    return { matched: true, suppressed };
  });
}

/** A bounce message found in the mailbox (delivery status notification). Only addresses we really wrote to are acted on. */
export function ingestBounce(b: NonNullable<InboundEmail["bounce"]>, now = new Date()) {
  let handled = 0;
  const targets = new Map<string, string | null>();
  for (const sid of b.studioIds) {
    const m = db().prepare("SELECT id,recipient FROM messages WHERE id=? AND kind!='reply'").get(sid) as { id: string; recipient: string | null } | undefined;
    if (m?.recipient) targets.set(m.recipient.toLowerCase(), m.id);
  }
  for (const r of b.recipients) {
    const a = addressOf(r);
    if (!a || targets.has(a)) continue;
    const known = db().prepare("SELECT id FROM messages WHERE recipient=? AND kind!='reply' ORDER BY sent_at DESC LIMIT 1").get(a) as { id: string } | undefined;
    if (known) targets.set(a, known.id);
  }
  for (const [email, messageId] of targets) {
    recordBounce({ email, kind: b.kind, detail: `${b.status} ${b.detail}`.trim(), messageId }, now);
    if (messageId) {
      db().prepare("UPDATE messages SET delivery='bounced',delivery_at=? WHERE id=?").run(now.toISOString(), messageId);
    }
    handled++;
  }
  if (!handled) logSend("bounce_unmatched", `Bounce notice for an address Studio never wrote to (${b.status || "no status"})`, {}, now);
  return handled;
}
