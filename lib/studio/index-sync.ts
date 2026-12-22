import type { DatabaseSync, StatementSync } from "node:sqlite";
import { score, type Lead } from "./model";

/** Denormalised row of leads_index derived from a lead (body stays the source of truth). */
export function indexRow(l: Lead) {
  const p = l.profile;
  const events = l.events ?? [];
  const notes = events.map((e) => e.text).join(" ");
  return {
    id: l.id,
    name: p.name,
    industry: p.industry ?? "",
    city: p.city ?? "",
    stage: l.stage,
    state: p.state ?? "",
    score: score(l),
    source: p.source ?? "",
    email: p.email ?? "",
    phone: p.phone ?? "",
    has_email: p.email ? 1 : 0,
    has_phone: p.phone ? 1 : 0,
    tags: (l.tags ?? []).join(","),
    owner_note: "",
    last_activity: events[0]?.date || l.created || "",
    next_action_at: l.blocked ? "" : l.follow || "",
    suppressed: l.blocked ? 1 : 0,
    created: l.created || "",
    has_demo: l.demo ? 1 : 0,
    share_expires: l.share && !l.blocked ? l.share.expires : 0,
    sent: l.sent || 0,
    updated_at: new Date().toISOString(),
    search: [p.name, p.city, p.industry, p.email, p.phone, p.services]
      .map((v) => v ?? "")
      .join(" ")
      .toLowerCase(),
    services: p.services ?? "",
    notes,
  };
}

const cols = [
  "id",
  "name",
  "industry",
  "city",
  "stage",
  "state",
  "score",
  "source",
  "email",
  "phone",
  "has_email",
  "has_phone",
  "tags",
  "owner_note",
  "last_activity",
  "next_action_at",
  "suppressed",
  "created",
  "has_demo",
  "share_expires",
  "sent",
  "updated_at",
  "search",
] as const;

const upsertSql = `INSERT OR REPLACE INTO leads_index(${cols.join(",")}) VALUES(${cols.map(() => "?").join(",")})`;
const ftsSql =
  "INSERT INTO leads_fts(rowid,id,name,industry,city,services,notes) VALUES(?,?,?,?,?,?,?)";

type Stmts = { upsert: StatementSync; fts: StatementSync };
const prepared = (d: DatabaseSync): Stmts => ({
  upsert: d.prepare(upsertSql),
  fts: d.prepare(ftsSql),
});
function put(d: DatabaseSync, s: Stmts, l: Lead, rowid: number | bigint) {
  const r = indexRow(l);
  s.upsert.run(...cols.map((c) => r[c]));
  // leads_fts is keyed by leads.rowid so updates and deletes avoid a table scan
  d.prepare("DELETE FROM leads_fts WHERE rowid=?").run(rowid);
  s.fts.run(rowid, r.id, r.name, r.industry, r.city, r.services, r.notes);
}

/** Upserts index and FTS rows. Call inside the transaction that saves the lead. */
export function syncIndex(d: DatabaseSync, l: Lead) {
  const row = d.prepare("SELECT rowid FROM leads WHERE id=?").get(l.id) as
    { rowid: number } | undefined;
  if (row) put(d, prepared(d), l, row.rowid);
}

export function dropIndex(d: DatabaseSync, id: string) {
  const row = d.prepare("SELECT rowid FROM leads WHERE id=?").get(id) as
    { rowid: number } | undefined;
  d.prepare("DELETE FROM leads_index WHERE id=?").run(id);
  if (row) d.prepare("DELETE FROM leads_fts WHERE rowid=?").run(row.rowid);
}

/** Backfills the whole index from leads.body. Caller owns the transaction. */
export function rebuildIndex(d: DatabaseSync) {
  d.exec("DELETE FROM leads_index; DELETE FROM leads_fts;");
  const s = prepared(d);
  const ins = d.prepare(ftsSql);
  let n = 0;
  for (const row of d.prepare("SELECT rowid,body FROM leads").all() as {
    rowid: number;
    body: string;
  }[]) {
    const l = JSON.parse(row.body) as Lead;
    const r = indexRow(l);
    s.upsert.run(...cols.map((c) => r[c]));
    ins.run(row.rowid, r.id, r.name, r.industry, r.city, r.services, r.notes);
    n++;
  }
  return n;
}
