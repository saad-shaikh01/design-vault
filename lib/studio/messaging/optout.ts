import { get, save, transaction } from "../store";
import { log, type Lead } from "../model";
import { addSuppression, leadKeys } from "./suppression";
import { cancelPending } from "./messages";
import { logSend } from "./log";
import { tokenLead } from "./unsubscribe";
import { db } from "../store";
import { stopLeadSequences } from "../sequences/stop";

/**
 * Do not contact: marks the lead, closes its pitch link, adds its email and phone to the
 * suppression list and cancels everything queued. The caller saves the lead.
 */
export function suppressLead(l: Lead, reason = "Do not contact", now = new Date()) {
  const cancelled = cancelPending(l.id, reason, now);
  stopLeadSequences(l.id, reason, now);
  for (const k of leadKeys(l))
    if (k.kind !== "domain") addSuppression(k.kind, k.key, reason, now);
  logSend("suppress", reason + (cancelled ? ` · ${cancelled} queued cancelled` : ""), { leadId: l.id }, now);
  if (l.blocked) return !!cancelled;
  l.blocked = true;
  l.follow = "";
  delete l.share;
  log(l, reason);
  return true;
}

/** Public /u/[token]: suppress the lead behind the token. Returns false for an unknown token. */
export function unsubscribe(token: string, now = new Date()) {
  const row = tokenLead(token);
  if (!row) return false;
  transaction(() => {
    try {
      // a merged duplicate's old links keep working: the alias points at the lead that absorbed it (P16)
      const alias = db().prepare("SELECT new_id FROM lead_aliases WHERE old_id=?").get(row.lead_id) as { new_id: string } | undefined;
      const l = get(alias?.new_id ?? row.lead_id);
      if (suppressLead(l, "Unsubscribed via link", now)) save(l);
    } catch {
      // the lead was deleted; nothing to protect
    }
    db()
      .prepare("UPDATE unsubscribe_tokens SET used_at=COALESCE(used_at,?) WHERE token=?")
      .run(now.toISOString(), token);
    logSend("unsubscribed", "Recipient used the unsubscribe link", { leadId: row.lead_id }, now);
  });
  return true;
}
