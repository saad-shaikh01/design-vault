import { db } from "../store";

/** Append-only audit trail (the table rejects UPDATE and DELETE). */
export function logSend(
  action: string,
  detail: string,
  ids: { leadId?: string | null; messageId?: string | null; channel?: string | null } = {},
  now = new Date(),
) {
  db()
    .prepare(
      "INSERT INTO send_log(ts,lead_id,message_id,channel,action,detail) VALUES(?,?,?,?,?,?)",
    )
    .run(
      now.toISOString(),
      ids.leadId ?? null,
      ids.messageId ?? null,
      ids.channel ?? null,
      action,
      detail.slice(0, 500),
    );
}
export function activity(leadId: string, type: string, detail: string, now = new Date()) {
  db()
    .prepare("INSERT INTO activity(lead_id,ts,type,detail) VALUES(?,?,?,?)")
    .run(leadId, now.toISOString(), type, detail.slice(0, 500));
}
export type SendLogRow = {
  id: number;
  ts: string;
  lead_id: string | null;
  message_id: string | null;
  channel: string | null;
  action: string;
  detail: string;
};
export const readLog = (opts: { messageId?: string; limit?: number } = {}) =>
  db()
    .prepare(
      `SELECT id,ts,lead_id,message_id,channel,action,detail FROM send_log ${opts.messageId ? "WHERE message_id=?" : ""} ORDER BY id DESC LIMIT ${Math.min(500, opts.limit ?? 100)}`,
    )
    .all(...(opts.messageId ? [opts.messageId] : [])) as SendLogRow[];
