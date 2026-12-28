import { test, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { profile } from "../lib/studio/model";
import { add, closeDb, db } from "../lib/studio/store";
import { leadChildren, leadRefs } from "../lib/studio/lead-refs";
import { childTables, leadTables } from "../lib/studio/compliance/tables";
import { eraseLead, previewErase } from "../lib/studio/compliance/erase";
import { buildExport } from "../lib/studio/compliance/export";
import { mergeLeads, undoMerge } from "../lib/studio/crm/merge";

/**
 * Cross-phase seam: every table that points at a lead must be classified for merge (P16) and covered by the erasure
 * sweep and export (P17). A phase that adds such a table without registering it in lib/studio/lead-refs.ts fails here.
 */
const dir = "exports/studio-lead-refs-test-" + randomUUID();
beforeAll(() => {
  process.env.STUDIO_DIR = dir;
});
afterAll(() => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});

type Col = { name: string; type: string; notnull: number; dflt_value: string | null; pk: number };
const cols = (t: string) => db().prepare(`PRAGMA table_info("${t}")`).all() as Col[];
const tableNames = () =>
  (db().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL%'").all() as { name: string }[])
    .map((r) => r.name)
    .filter((n) => !/^leads_fts/.test(n));
/** Same notion as the erasure sweep, widened to any column that names a lead. */
const LEAD_COL = /(^|_)lead(_id)?$/;
// tables that hold a lead column but are not "about the person": own handling, listed here on purpose
const NOT_ABOUT_A_LEAD = new Set(["leads", "leads_index", "lead_aliases", "merge_log"]);
const ERASE_BY_NAME = new Set(["assets", "send_log", "bounces"]); // handled by name in compliance/erase.ts

test("every table with a lead column is classified in lead-refs.ts", () => {
  db(); // migrate
  const found: string[] = [];
  for (const t of tableNames()) {
    if (NOT_ABOUT_A_LEAD.has(t)) continue;
    for (const c of cols(t)) if (LEAD_COL.test(c.name)) found.push(`${t}.${c.name}`);
  }
  const registered = new Set(leadRefs.map((r) => `${r.table}.${r.column}`));
  // bounces is registered; tables with a lead column that nobody registered would be orphaned by a merge or survive an erasure
  const missing = found.filter((f) => !registered.has(f));
  expect(missing, `add these to lib/studio/lead-refs.ts: ${missing.join(", ")}`).toEqual([]);
  const stale = [...registered].filter((r) => !found.includes(r));
  expect(stale, `registered but no such column: ${stale.join(", ")}`).toEqual([]);
});

test("every child of a lead-owned parent (project_id / invoice_id) is registered for erasure", () => {
  db();
  const parents = new Map([["project_id", "projects"], ["invoice_id", "invoices"]]);
  const LINKS_ONLY = new Set(["referrals"]); // project_id there is a reference, the row is owned by a lead
  const missing: string[] = [];
  for (const t of tableNames())
    for (const c of cols(t)) {
      const parent = parents.get(c.name);
      if (!parent || t === parent || LINKS_ONLY.has(t)) continue;
      if (!leadChildren.some((x) => x.table === t && x.fk === c.name && x.parent === parent)) missing.push(`${t}.${c.name}`);
    }
  expect(missing, `register in leadChildren: ${missing.join(", ")}`).toEqual([]);
  for (const c of leadChildren) {
    expect(tableNames()).toContain(c.table);
    expect(cols(c.table).map((x) => x.name)).toContain(c.fk);
    expect(leadRefs.some((r) => r.table === c.parent && (r.column === "lead_id" || r.column === "lead"))).toBe(true);
  }
  expect(childTables().map((c) => c.table).sort()).toEqual(leadChildren.map((c) => c.table).sort());
});

test("the erasure sweep covers exactly the registered lead_id / lead tables", () => {
  db();
  const swept = new Set(leadTables().map((t) => `${t.table}.${t.column}`));
  for (const r of leadRefs) {
    if (r.column !== "lead_id" && r.column !== "lead") continue; // referrer_lead_id has its own statement in erase.ts
    if (ERASE_BY_NAME.has(r.table)) continue;
    expect(swept.has(`${r.table}.${r.column}`), `erasure sweep misses ${r.table}.${r.column}`).toBe(true);
  }
  for (const s of swept) expect(leadRefs.some((r) => `${r.table}.${r.column}` === s), `swept but unregistered ${s}`).toBe(true);
});

test("every registered merge kind is one the merge code understands, and 'none' says why", () => {
  for (const r of leadRefs) {
    expect(["move", "solo", "special", "none"]).toContain(r.merge);
    if (r.merge === "move") expect(r.id, r.table).toBeTruthy();
    if (r.merge === "none") expect(r.why, r.table).toBeTruthy();
  }
});

// ---- behaviour: fill every registered table for one lead, then merge, undo and erase ----
const q = (s: string) => `"${s}"`;
let seq = 0;
/** Insert one plausible row into `table` with the given column values; remaining NOT NULL columns get type defaults. */
function insertRow(table: string, set: Record<string, string | number | null>) {
  const c = cols(table);
  const row: Record<string, string | number | null> = {};
  for (const col of c) {
    if (col.name in set) row[col.name] = set[col.name];
    else if (col.dflt_value !== null || (col.pk === 1 && /^INTEGER$/i.test(col.type))) continue; // rowid / autoincrement keys
    else if (col.notnull || col.pk) row[col.name] = /INT|REAL/i.test(col.type) ? ++seq : col.pk ? `${table}-${++seq}-${randomUUID().slice(0, 8)}` : "x" + ++seq;
  }
  // plausible values that satisfy CHECK constraints
  const fix: Record<string, Record<string, string | number>> = {
    consent_records: { source: "web", basis: "consent", jurisdiction: "" },
    proposals: { status: "draft" },
    invoices: { status: "draft" },
  };
  for (const [k, v] of Object.entries(fix[table] ?? {})) if (!(k in set)) row[k] = v;
  const names = Object.keys(row);
  const run = (r: Record<string, string | number | null>) =>
    db().prepare(`INSERT INTO ${q(table)}(${names.map(q).join(",")}) VALUES(${names.map(() => "?").join(",")})`).run(...names.map((n) => r[n] as string | number | null));
  run(row);
  return row;
}
const refsTo = (id: string) => {
  const out: string[] = [];
  for (const t of tableNames()) {
    if (NOT_ABOUT_A_LEAD.has(t)) continue;
    for (const c of cols(t)) {
      if (!LEAD_COL.test(c.name)) continue;
      const n = (db().prepare(`SELECT COUNT(*) n FROM ${q(t)} WHERE ${q(c.name)}=?`).get(id) as { n: number }).n;
      if (n) out.push(`${t}.${c.name}:${n}`);
    }
  }
  return out.sort();
};
function fill(leadId: string) {
  const made: { table: string; row: Record<string, string | number | null> }[] = [];
  for (const r of leadRefs) {
    if (["messages", "send_log", "lead_sequences", "field_values"].includes(r.table)) continue; // exercised by the P16/P17 suites
    if (r.table === "bounces") continue;
    made.push({ table: r.table, row: insertRow(r.table, { [r.column]: leadId }) });
  }
  // children through their parents
  for (const c of leadChildren) {
    if (c.parent === "invoices") continue; // payments and credit notes exist only on issued invoices (covered by the retention test)
    const parentRow = made.find((m) => m.table === c.parent && m.row.lead_id === leadId);
    if (parentRow) made.push({ table: c.table, row: insertRow(c.table, { [c.fk]: parentRow.row.id as string }) });
  }
  return made;
}
const mk = (name: string, email: string) =>
  add([profile.parse({ name, industry: "Dental", city: "Leeds", email, phone: "+4478411" + String(++seq).padStart(5, "0"), contact: "Pat", state: "Missing", source: "Google Maps" })])[0];

test("merge moves every registered table to the kept lead and undo brings it back", () => {
  const keep = mk("Keep Dental", "keep@refs-test.example");
  const gone = mk("Gone Dental", "gone@refs-test.example");
  fill(gone);
  const before = refsTo(gone);
  expect(before.length).toBeGreaterThan(15);
  const mergeId = mergeLeads(keep, gone, { confirm: true });
  const after = refsTo(gone);
  // nothing but the append-only log keeps pointing at the removed lead
  expect(after.filter((x) => !x.startsWith("send_log."))).toEqual([]);
  for (const t of ["proposals", "invoices", "projects", "assist_log", "notifications", "pitch_events", "demo_deploys", "consent_log", "sourcing_candidates", "recurring_plans"])
    expect(refsTo(keep).some((x) => x.startsWith(t + ".")), t).toBe(true);
  undoMerge(mergeId);
  expect(refsTo(gone).filter((x) => !x.startsWith("send_log."))).toEqual(before.filter((x) => !x.startsWith("send_log.")));
});

test("merge keeps the kept lead's one-row-per-lead records and restores the other on undo", () => {
  const keep = mk("Keep Two", "keep2@refs-test.example");
  const gone = mk("Gone Two", "gone2@refs-test.example");
  insertRow("pitch_options", { lead_id: keep });
  insertRow("pitch_options", { lead_id: gone });
  insertRow("consent_records", { lead_id: gone });
  const id = mergeLeads(keep, gone, { confirm: true });
  expect(refsTo(keep).filter((x) => x.startsWith("pitch_options.") || x.startsWith("consent_records."))).toEqual(["consent_records.lead_id:1", "pitch_options.lead_id:1"]);
  undoMerge(id);
  expect(refsTo(gone).filter((x) => x.startsWith("pitch_options.") || x.startsWith("consent_records."))).toEqual(["consent_records.lead_id:1", "pitch_options.lead_id:1"]);
  expect(refsTo(keep).filter((x) => x.startsWith("pitch_options."))).toEqual(["pitch_options.lead_id:1"]);
});

test("erasure leaves no row pointing at the lead, children included, and export lists them", () => {
  const victim = mk("Victim Dental", "victim@refs-test.example");
  const made = fill(victim);
  const children = made.filter((m) => leadChildren.some((c) => c.table === m.table));
  expect(children.length).toBe(leadChildren.filter((c) => c.parent !== "invoices").length);
  const exp = buildExport(victim);
  for (const c of children) expect(Object.keys(exp.tables), c.table).toContain(c.table);
  for (const t of ["proposals", "invoices"]) for (const row of exp.tables[t] as Record<string, unknown>[]) expect(row).not.toHaveProperty("token");
  const p = previewErase(victim);
  for (const c of children) expect(p.counts.some((x) => x.table === c.table && x.rows > 0), c.table).toBe(true);
  eraseLead(victim, p.token);
  expect(refsTo(victim)).toEqual([]);
  for (const c of children) {
    const fk = leadChildren.find((x) => x.table === c.table)!.fk;
    expect((db().prepare(`SELECT COUNT(*) n FROM ${q(c.table)} WHERE ${q(fk)}=?`).get(c.row[fk] as string) as { n: number }).n, c.table).toBe(0);
  }
});

test("erasure keeps issued invoices, proposals and their payments (accounting records) and deletes the rest", () => {
  const victim = mk("Billed Dental", "billed@refs-test.example");
  const made = fill(victim); // draft rows: erasable
  const draftInvoice = made.find((m) => m.table === "invoices")!;
  const issued = insertRow("invoices", { lead_id: victim, status: "sent" });
  insertRow("payments", { invoice_id: issued.id as string });
  insertRow("proposals", { lead_id: victim, status: "accepted" });
  const p = previewErase(victim);
  expect(p.keeps.join(" ")).toMatch(/accounting records/);
  expect(() => eraseLead(victim, p.token)).not.toThrow();
  const left = refsTo(victim);
  expect(left).toEqual(["invoices.lead_id:1", "proposals.lead_id:1"]);
  expect((db().prepare("SELECT COUNT(*) n FROM payments WHERE invoice_id=?").get(issued.id as string) as { n: number }).n).toBe(1);
  expect((db().prepare("SELECT COUNT(*) n FROM invoices WHERE id=?").get(draftInvoice.row.id as string) as { n: number }).n).toBe(0);
});

test("merge moves draft proposals and invoices but leaves issued ones (frozen records) where they are", () => {
  const keep = mk("Keep Three", "keep3@refs-test.example");
  const gone = mk("Gone Three", "gone3@refs-test.example");
  insertRow("invoices", { lead_id: gone, status: "draft" });
  insertRow("invoices", { lead_id: gone, status: "sent" });
  insertRow("proposals", { lead_id: gone, status: "draft" });
  insertRow("proposals", { lead_id: gone, status: "accepted" });
  expect(() => mergeLeads(keep, gone, { confirm: true })).not.toThrow();
  expect(refsTo(keep).filter((x) => /^(invoices|proposals)\./.test(x))).toEqual(["invoices.lead_id:1", "proposals.lead_id:1"]);
  expect(refsTo(gone).filter((x) => /^(invoices|proposals)\./.test(x))).toEqual(["invoices.lead_id:1", "proposals.lead_id:1"]);
});
