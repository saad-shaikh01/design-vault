import { createHash } from "node:crypto";
import { db } from "../store";

export type AuditRow = { id: number; ts: string; action: string; lead_ref: string; detail: string };

/** Short, non-reversible reference to a lead. The audit log never stores names, emails or phone numbers. */
export const leadRef = (leadId: string) => createHash("sha256").update("lead:" + leadId).digest("hex").slice(0, 12);

/** Append-only record of data-rights actions (the table rejects UPDATE and DELETE). `detail` must hold counts and ids only. */
export function audit(action: string, ref: string, detail: Record<string, unknown> = {}, now = new Date()) {
  db()
    .prepare("INSERT INTO compliance_audit(ts,action,lead_ref,detail) VALUES(?,?,?,?)")
    .run(now.toISOString(), action, ref, JSON.stringify(detail).slice(0, 1000));
}
export const listAudit = (limit = 100) =>
  db().prepare("SELECT id,ts,action,lead_ref,detail FROM compliance_audit ORDER BY id DESC LIMIT ?").all(limit) as AuditRow[];
