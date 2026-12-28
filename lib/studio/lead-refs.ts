/**
 * The one list of every table that points at a lead, shared by lead merging (P16) and erasure (P17).
 *
 * Each phase adds tables; a table that references a lead and is missing here would be orphaned by a merge or survive an
 * erasure. `tests/studio-lead-refs.test.ts` scans the migrated schema and fails when a table with a lead column (or a
 * child of one) is not classified below, and when the erasure sweep does not cover the same set.
 *
 * merge:  move    rows are re-pointed at the kept lead (undoable by id)
 *         solo    at most one row per lead (lead id is the key): the kept lead's row wins, the other is kept in the merge log
 *         special handled by name in crm/merge.ts (key clashes)
 *         none    stays as is on purpose (see `why`)
 * erase:  every table here with a lead_id/lead column is deleted by the schema-driven sweep in compliance/tables.ts;
 *         `leadChildren` are deleted first because they reach the lead only through their parent row.
 */
export type LeadRef = { table: string; column: string; id?: string; merge: "move" | "solo" | "special" | "none"; why?: string };

export const leadRefs: LeadRef[] = [
  // P0-P8
  { table: "messages", column: "lead_id", id: "id", merge: "move" },
  { table: "tasks", column: "lead_id", id: "id", merge: "move" },
  { table: "activity", column: "lead_id", id: "id", merge: "move" },
  { table: "bounces", column: "lead_id", id: "id", merge: "move" },
  { table: "assets", column: "lead", id: "id", merge: "move" },
  { table: "unsubscribe_tokens", column: "lead_id", id: "token", merge: "move" },
  { table: "lead_sequences", column: "lead_id", merge: "special" },
  { table: "send_log", column: "lead_id", merge: "none", why: "append-only audit trail; the merge adds its own line and lead_aliases keeps the old id resolvable" },
  // P10
  { table: "sourcing_candidates", column: "lead_id", id: "id", merge: "move" },
  // P11
  { table: "pitch_events", column: "lead_id", id: "id", merge: "move" },
  { table: "pitch_alerts", column: "lead_id", id: "id", merge: "move" },
  { table: "pitch_options", column: "lead_id", merge: "solo" },
  { table: "demo_deploys", column: "lead_id", id: "id", merge: "move" },
  // P12
  { table: "notifications", column: "lead_id", id: "id", merge: "move" },
  // P13
  { table: "assist_log", column: "lead_id", id: "id", merge: "move" },
  // P14
  { table: "proposals", column: "lead_id", id: "id", merge: "move" },
  { table: "invoices", column: "lead_id", id: "id", merge: "move" },
  { table: "recurring_plans", column: "lead_id", id: "id", merge: "move" },
  // P15
  { table: "projects", column: "lead_id", id: "id", merge: "move" },
  { table: "referrals", column: "lead_id", id: "id", merge: "move" },
  { table: "referrals", column: "referrer_lead_id", id: "id", merge: "move" },
  // P16
  { table: "contacts", column: "lead_id", id: "id", merge: "move" },
  { table: "interactions", column: "lead_id", id: "id", merge: "move" },
  { table: "field_values", column: "lead_id", merge: "special" },
  // P17
  { table: "consent_records", column: "lead_id", merge: "solo" },
  { table: "consent_log", column: "lead_id", id: "id", merge: "move" },
];

/** Tables that belong to a lead only through a parent row. They move with the parent in a merge; erasure deletes them with it. */
export type LeadChild = { table: string; fk: string; parent: string };
export const leadChildren: LeadChild[] = [
  // P14: parent invoices
  { table: "payments", fk: "invoice_id", parent: "invoices" },
  { table: "credit_notes", fk: "invoice_id", parent: "invoices" },
  // P15: parent projects
  { table: "project_events", fk: "project_id", parent: "projects" },
  { table: "project_files", fk: "project_id", parent: "projects" },
  { table: "project_messages", fk: "project_id", parent: "projects" },
  { table: "project_milestones", fk: "project_id", parent: "projects" },
  { table: "project_revisions", fk: "project_id", parent: "projects" },
  { table: "project_approvals", fk: "project_id", parent: "projects" },
  { table: "project_checklist", fk: "project_id", parent: "projects" },
  { table: "portal_links", fk: "project_id", parent: "projects" },
  { table: "testimonials", fk: "project_id", parent: "projects" },
];

/** Columns that name a lead without being the table's own lead_id / lead (kept in the registry, erased by `referrals.lead_id` rows). */
export const extraLeadColumns = ["referrer_lead_id"];

/**
 * Accounting records the erasure keeps (tax and bookkeeping duty, and the database refuses to delete them):
 * issued proposals and invoices, with their payments and credit notes. Drafts are deleted. Table -> SQL condition on the row.
 * Everything else in the tables above is erased.
 */
export const retainedOnErase: Record<string, string> = {
  proposals: "status<>'draft'",
  invoices: "status<>'draft'",
};
/** Append-only logs that belong to a lead's own data and are removed with it (their guard triggers are lifted inside the erasure transaction). */
export const appendOnlyOnErase = ["project_events"];
