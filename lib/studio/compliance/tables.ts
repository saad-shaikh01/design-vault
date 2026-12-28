import { db } from "../store";

/** Tables handled by name, never by the generic lead_id sweep. */
const SPECIAL = new Set(["leads", "leads_index", "leads_fts", "assets", "counters", "send_log", "bounces", "inbox_unmatched", "compliance_audit", "tombstones"]);

/**
 * Every table that stores rows about a lead through a `lead_id` or `lead` column. Found from the schema, so tables added
 * by later phases are erased and exported too without this file knowing about them.
 */
export function leadTables() {
  const rows = db().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL%'").all() as { name: string }[];
  const out: { table: string; column: string }[] = [];
  for (const { name } of rows) {
    if (SPECIAL.has(name)) continue;
    const cols = (db().prepare(`PRAGMA table_info("${name.replaceAll('"', '""')}")`).all() as { name: string }[]).map((c) => c.name);
    const column = cols.includes("lead_id") ? "lead_id" : cols.includes("lead") ? "lead" : "";
    if (column) out.push({ table: name, column });
  }
  return out;
}
