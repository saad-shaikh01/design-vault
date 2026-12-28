import { db } from "../store";
import { activity, logSend } from "../messaging/log";

/** Stages in which a sequence may keep going. Anything later (Interested, Meeting, …, Lost) stops it. */
export const OPEN_STAGES = ["New", "Qualified", "Demo ready", "Contacted"];

function cancelQueued(leadId: string, sequenceId: string, reason: string, now: Date) {
  const d = db();
  const queued = d
    .prepare(
      "SELECT id,channel FROM messages WHERE lead_id=? AND sequence_id=? AND status IN ('draft','approved','scheduled')",
    )
    .all(leadId, sequenceId) as { id: string; channel: string }[];
  for (const m of queued) {
    d.prepare("UPDATE messages SET status='cancelled',scheduled_at=NULL,error=? WHERE id=?").run(
      "Sequence stopped: " + reason,
      m.id,
    );
    d.prepare("UPDATE tasks SET done=1 WHERE id=?").run("seqmsg-" + m.id);
    logSend("cancel", "Sequence stopped: " + reason, { leadId, messageId: m.id, channel: m.channel }, now);
  }
}

type Active = { sequence_id: string; step: number };

/**
 * Stops every running sequence of a lead and cancels the unsent messages those sequences created.
 * Used for replies, opt-outs, suppression, stage changes and the owner's "stop". Safe to call twice.
 * Depends only on the database so that opt-out code can import it without a cycle.
 */
export function stopLeadSequences(leadId: string, reason: string, now = new Date(), only?: string) {
  const d = db();
  const rows = d
    .prepare(
      `SELECT sequence_id,step FROM lead_sequences WHERE lead_id=? AND status='active'${only ? " AND sequence_id=?" : ""}`,
    )
    .all(...(only ? [leadId, only] : [leadId])) as Active[];
  const stamp = now.toISOString();
  for (const r of rows) {
    d.prepare(
      "UPDATE lead_sequences SET status='stopped',stop_reason=?,updated_at=? WHERE lead_id=? AND sequence_id=? AND status='active'",
    ).run(reason.slice(0, 200), stamp, leadId, r.sequence_id);
    cancelQueued(leadId, r.sequence_id, reason, now);
    logSend("sequence_stop", `${r.sequence_id} · ${reason}`, { leadId }, now);
    activity(leadId, "sequence", `Sequence stopped · ${reason}`, now);
  }
  // a finished sequence can still have its last message queued: a reply or opt-out cancels that too
  const done = d
    .prepare(
      `SELECT sequence_id FROM lead_sequences WHERE lead_id=? AND status='completed'${only ? " AND sequence_id=?" : ""}`,
    )
    .all(...(only ? [leadId, only] : [leadId])) as { sequence_id: string }[];
  for (const r of done) cancelQueued(leadId, r.sequence_id, reason, now);
  return rows.length;
}
