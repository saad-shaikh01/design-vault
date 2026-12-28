import { db } from "../store";
import { audit } from "./audit";
import { CHECKLIST, getComplianceSettings } from "./settings";

export const isAcked = (sequenceId: string) => !!db().prepare("SELECT 1 FROM checklist_acks WHERE sequence_id=?").get(sequenceId);
export const needsChecklist = (sequenceId: string) => getComplianceSettings().requireChecklist && !isAcked(sequenceId);

/** Records that the owner went through every item for this sequence's first batch. */
export function ackChecklist(sequenceId: string, checked: unknown, now = new Date()) {
  if (!Array.isArray(checked) || checked.length !== CHECKLIST.length || !checked.every((c) => c === true))
    throw Error("Tick every item to continue");
  db()
    .prepare("INSERT INTO checklist_acks(sequence_id,acked_at,items) VALUES(?,?,?) ON CONFLICT(sequence_id) DO UPDATE SET acked_at=excluded.acked_at,items=excluded.items")
    .run(sequenceId, now.toISOString(), String(CHECKLIST.length));
  audit("checklist", "", { sequenceId }, now);
}
/** Server-side gate used by the sequence approval: the checklist cannot be skipped by calling the API directly. */
export function requireChecklist(sequenceId: string, checked: unknown) {
  if (!needsChecklist(sequenceId)) return;
  ackChecklist(sequenceId, checked);
}
