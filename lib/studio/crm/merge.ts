import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, get, save, transaction } from "../store";
import { dropIndex, syncIndex } from "../index-sync";
import { log, stages, type Lead } from "../model";
import { suppressLead } from "../messaging/optout";
import { leadKeys, suppressedBy } from "../messaging/suppression";
import { logSend } from "../messaging/log";
import { oneLine, record } from "./util";
import { leadRefs, retainedOnErase } from "../lead-refs";

/**
 * Merging duplicate leads and contacts.
 *
 * - Preview first: `previewMerge` writes nothing and lists what moves, what is filled in and what is lost-by-design.
 * - Nothing is deleted: notes, messages, send history, tasks, calls, files, contacts and custom values move to the
 *   kept lead; the removed lead's full record is stored in merge_log so `undoMerge` can bring it back.
 * - Suppression survives: the kept lead is do-not-contact when either lead was, and its keys are suppressed.
 * - Old unsubscribe links of the removed lead keep working through lead_aliases.
 */
export type MoveTable = { table: string; column: string; id: string };
/** Tables keyed by lead whose rows move to the kept lead. Derived from the shared registry in lead-refs.ts. */
export const moveTables: MoveTable[] = [
  ...leadRefs.filter((r) => r.merge === "move").map((r) => ({ table: r.table, column: r.column, id: r.id! })),
];
/** Snapshot key: the table name, plus the column when a table is moved through a second column. */
const keyOf = (t: MoveTable) => (t.column === "lead_id" || t.column === "lead" ? t.table : `${t.table}.${t.column}`);
/** Tables with exactly one row per lead: the kept lead's row wins; the other row is stored in the merge log and restored by undo. */
const soloTables = leadRefs.filter((r) => r.merge === "solo").map((r) => r.table);
export function registerMoveTable(t: MoveTable) {
  if (!moveTables.some((m) => m.table === t.table && m.column === t.column)) moveTables.push(t);
}

const uuid = z.uuid();
const rank = (s: string) => stages.indexOf(s as (typeof stages)[number]);
const empty = (v: unknown) => v === "" || v === 0 || v === undefined || v === null || v === "Unknown";

export type MergePreview = {
  primary: { id: string; name: string; stage: string };
  secondary: { id: string; name: string; stage: string };
  counts: Record<string, number>;
  filled: string[];
  tags: string[];
  stage: string;
  suppressed: boolean;
  warnings: string[];
};

type Plan = { merged: Lead; preview: MergePreview; contactsToCreate: { name: string; email: string; phone: string }[] };

function plan(a: Lead, b: Lead): Plan {
  const merged = structuredClone(a) as Lead;
  const filled: string[] = [];
  const warnings: string[] = [];
  for (const k of Object.keys(b.profile) as (keyof Lead["profile"])[]) {
    if (empty(merged.profile[k]) && !empty(b.profile[k])) {
      (merged.profile as Record<string, unknown>)[k] = b.profile[k];
      filled.push(k);
    }
  }
  const tags = [...(a.tags ?? [])];
  for (const t of b.tags ?? []) if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
  merged.tags = tags.slice(0, 20);
  // stage: the furthest forward, and Lost only when both are lost
  merged.stage =
    a.stage === "Lost" && b.stage !== "Lost" ? b.stage : b.stage === "Lost" ? a.stage : rank(b.stage) > rank(a.stage) ? b.stage : a.stage;
  merged.sent = (a.sent || 0) + (b.sent || 0);
  merged.optIn = a.optIn ?? b.optIn;
  for (const k of ["audit", "demo", "art", "paid"] as const)
    if (!a[k] && b[k]) (merged as Record<string, unknown>)[k] = b[k];
  if (!a.share && b.share) merged.share = b.share;
  else if (a.share && b.share && b.share.expires > Date.now() && !b.blocked)
    warnings.push("The removed lead's active pitch link will stop working; the kept lead's link stays.");
  merged.files = [...a.files, ...b.files.filter((f) => !a.files.some((x) => x.id === f.id))];
  const follows = [a.follow, b.follow].filter(Boolean).sort();
  merged.follow = follows[0] ?? "";
  const suppressed = a.blocked || b.blocked || !!suppressedBy(a) || !!suppressedBy(b);
  if (suppressed && !a.blocked) warnings.push("The kept lead will be marked do not contact, because the other lead was suppressed.");
  const labelled = b.events.map((e) => ({ ...e, text: `[from ${b.profile.name}] ${e.text}` }));
  merged.events = [...a.events, ...labelled].sort((x, y) => Date.parse(y.date) - Date.parse(x.date));
  // a different email or phone becomes a contact so no reachable detail is lost
  const contactsToCreate: Plan["contactsToCreate"] = [];
  const same = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase();
  const digits = (v: string) => v.replace(/\D/g, "");
  const newEmail = b.profile.email && !same(a.profile.email, b.profile.email);
  const newPhone = b.profile.phone && digits(b.profile.phone) !== digits(a.profile.phone);
  if (newEmail || newPhone)
    contactsToCreate.push({
      name: b.profile.contact || b.profile.name,
      email: newEmail ? b.profile.email : "",
      phone: newPhone ? b.profile.phone : "",
    });
  const counts: Record<string, number> = {};
  for (const m of moveTables) {
    const n = (db().prepare(`SELECT count(*) n FROM ${m.table} WHERE ${m.column}=?`).get(b.id) as { n: number }).n;
    if (n) counts[m.table] = n;
  }
  const fv = (db().prepare("SELECT count(*) n FROM field_values WHERE lead_id=?").get(b.id) as { n: number }).n;
  if (fv) counts.custom_fields = fv;
  const seq = (db().prepare("SELECT count(*) n FROM lead_sequences WHERE lead_id=?").get(b.id) as { n: number }).n;
  if (seq) counts.sequences = seq;
  return {
    merged,
    contactsToCreate,
    preview: {
      primary: { id: a.id, name: a.profile.name, stage: a.stage },
      secondary: { id: b.id, name: b.profile.name, stage: b.stage },
      counts,
      filled,
      tags: merged.tags,
      stage: merged.stage,
      suppressed,
      warnings,
    },
  };
}

function pair(primaryId: unknown, secondaryId: unknown) {
  const p = uuid.parse(primaryId);
  const s = uuid.parse(secondaryId);
  if (p === s) throw Error("Choose two different leads");
  return [get(p), get(s)] as const;
}

export function previewMerge(primaryId: unknown, secondaryId: unknown): MergePreview {
  const [a, b] = pair(primaryId, secondaryId);
  return plan(a, b).preview;
}

type Snapshot = {
  primaryBody: string;
  primaryRev: number;
  secondaryBody: string;
  secondaryRev: number;
  moved: Record<string, string[]>;
  messageOverrides: { id: string; sequence_id: string | null; step: number | null }[];
  soloMoved?: string[];
  soloDropped?: { table: string; row: Record<string, unknown> }[];
  fieldMoved: string[];
  fieldDropped: { field_id: string; value: string }[];
  seqMoved: string[];
  seqDropped: Record<string, unknown>[];
  contactsCreated: string[];
  suppressionAdded: string[];
};

const ids = (sql: string, ...args: string[]) => (db().prepare(sql).all(...args) as { id: string }[]).map((r) => r.id);

export function mergeLeads(primaryId: unknown, secondaryId: unknown, input: { confirm?: boolean } = {}, now = new Date()) {
  if (input.confirm !== true) throw Error("Review the preview and confirm the merge");
  return transaction(() => {
    const [a, b] = pair(primaryId, secondaryId);
    const { merged, preview, contactsToCreate } = plan(a, b);
    const d = db();
    const snap: Snapshot = {
      primaryBody: JSON.stringify(a),
      primaryRev: a.version,
      secondaryBody: JSON.stringify(b),
      secondaryRev: b.version,
      moved: {},
      messageOverrides: [],
      soloMoved: [],
      soloDropped: [],
      fieldMoved: [],
      fieldDropped: [],
      seqMoved: [],
      seqDropped: [],
      contactsCreated: [],
      suppressionAdded: [],
    };
    // 1. messages in the same sequence step would collide on the unique index: detach them from the step, remember how they were
    const taken = new Set(
      (d.prepare("SELECT sequence_id,step FROM messages WHERE lead_id=? AND sequence_id IS NOT NULL AND step IS NOT NULL").all(a.id) as {
        sequence_id: string;
        step: number;
      }[]).map((r) => r.sequence_id + ":" + r.step),
    );
    for (const m of d.prepare("SELECT id,sequence_id,step FROM messages WHERE lead_id=? AND sequence_id IS NOT NULL AND step IS NOT NULL").all(b.id) as {
      id: string;
      sequence_id: string;
      step: number;
    }[])
      if (taken.has(m.sequence_id + ":" + m.step)) {
        snap.messageOverrides.push(m);
        d.prepare("UPDATE messages SET sequence_id=NULL,step=NULL WHERE id=?").run(m.id);
      }
    // 2. move every lead-keyed row
    for (const t of moveTables) {
      // issued proposals and invoices are frozen accounting records: the database refuses to re-point them, they stay under the old id (lead_aliases resolves it)
      const only = retainedOnErase[t.table] ? ` AND NOT (${retainedOnErase[t.table]})` : "";
      const rows = ids(`SELECT ${t.id} id FROM ${t.table} WHERE ${t.column}=?${only}`, b.id);
      if (!rows.length) continue;
      snap.moved[keyOf(t)] = rows;
      d.prepare(`UPDATE ${t.table} SET ${t.column}=? WHERE ${t.column}=?${only}`).run(a.id, b.id);
    }
    // 2b. one-row-per-lead tables (pitch password and video, consent record)
    for (const table of soloTables) {
      const theirs = d.prepare(`SELECT * FROM ${table} WHERE lead_id=?`).get(b.id) as Record<string, unknown> | undefined;
      if (!theirs) continue;
      if ((d.prepare(`SELECT 1 FROM ${table} WHERE lead_id=?`).get(a.id))) {
        snap.soloDropped!.push({ table, row: theirs });
        d.prepare(`DELETE FROM ${table} WHERE lead_id=?`).run(b.id);
      } else {
        snap.soloMoved!.push(table);
        d.prepare(`UPDATE ${table} SET lead_id=? WHERE lead_id=?`).run(a.id, b.id);
      }
    }
    // contacts that came across are no longer primary
    if (snap.moved.contacts) d.prepare("UPDATE contacts SET is_primary=0 WHERE lead_id=? AND id IN (" + snap.moved.contacts.map(() => "?").join(",") + ")").run(a.id, ...snap.moved.contacts);
    // 3. custom values: the kept lead's value wins on a clash
    const mine = new Set((d.prepare("SELECT field_id FROM field_values WHERE lead_id=?").all(a.id) as { field_id: string }[]).map((r) => r.field_id));
    for (const v of d.prepare("SELECT field_id,value FROM field_values WHERE lead_id=?").all(b.id) as { field_id: string; value: string }[]) {
      if (mine.has(v.field_id)) snap.fieldDropped.push(v);
      else {
        snap.fieldMoved.push(v.field_id);
        d.prepare("UPDATE field_values SET lead_id=? WHERE lead_id=? AND field_id=?").run(a.id, b.id, v.field_id);
      }
    }
    d.prepare("DELETE FROM field_values WHERE lead_id=?").run(b.id);
    // 4. sequence enrolments: the kept lead's enrolment wins on a clash
    const mySeq = new Set((d.prepare("SELECT sequence_id FROM lead_sequences WHERE lead_id=?").all(a.id) as { sequence_id: string }[]).map((r) => r.sequence_id));
    for (const row of d.prepare("SELECT * FROM lead_sequences WHERE lead_id=?").all(b.id) as Record<string, unknown>[]) {
      if (mySeq.has(row.sequence_id as string)) snap.seqDropped.push(row);
      else {
        snap.seqMoved.push(row.sequence_id as string);
        d.prepare("UPDATE lead_sequences SET lead_id=? WHERE lead_id=? AND sequence_id=?").run(a.id, b.id, row.sequence_id as string);
      }
    }
    d.prepare("DELETE FROM lead_sequences WHERE lead_id=?").run(b.id);
    // 5. contacts for the removed lead's own email / phone
    const ts = now.toISOString();
    for (const c of contactsToCreate) {
      const id = randomUUID();
      snap.contactsCreated.push(id);
      const primary = (d.prepare("SELECT count(*) n FROM contacts WHERE lead_id=?").get(a.id) as { n: number }).n === 0 ? 1 : 0;
      d.prepare("INSERT INTO contacts(id,lead_id,name,role,email,phone,best_channel,timezone,is_primary,note,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(
        id, a.id, c.name.slice(0, 120), "", c.email, c.phone.slice(0, 40), "", "", primary, "Kept from a merged duplicate", ts, ts,
      );
    }
    // 6. remove the duplicate row (its assets already moved) and point its old identity at the kept lead
    dropIndex(d, b.id);
    d.prepare("DELETE FROM leads WHERE id=?").run(b.id);
    d.prepare("INSERT OR REPLACE INTO lead_aliases(old_id,new_id,created_at) VALUES(?,?,?)").run(b.id, a.id, ts);
    // 7. the kept lead: suppression first, so queued messages of both leads are cancelled and sequences stop
    Object.assign(a, merged);
    const knownKeys = new Set((d.prepare("SELECT key FROM suppression").all() as { key: string }[]).map((r) => r.key));
    if (preview.suppressed) {
      suppressLead(a, "Merged with a do-not-contact lead", now);
      snap.suppressionAdded = leadKeys(a).filter((k) => k.kind !== "domain" && !knownKeys.has(k.key)).map((k) => k.key);
    }
    log(a, `Merged with ${b.profile.name} (${b.id}); notes, messages and history moved here`);
    save(a);
    const post = get(a.id).version;
    const mergeId = randomUUID();
    d.prepare("INSERT INTO merge_log(id,ts,kind,primary_id,secondary_id,summary,snapshot,post_version) VALUES(?,?,'lead',?,?,?,?,?)").run(
      mergeId, ts, a.id, b.id, oneLine(`${b.profile.name} → ${a.profile.name}`, 200), JSON.stringify(snap), post,
    );
    record(a.id, "merge", `Merged with ${b.profile.name}`, ts);
    logSend("merge", `Merged ${b.id} into ${a.id}`, { leadId: a.id }, now);
    return mergeId;
  });
}

export type MergeRow = { id: string; ts: string; kind: string; primary_id: string; secondary_id: string; summary: string; undone_at: string | null; undoable: boolean };
export function listMerges(limit = 50): MergeRow[] {
  return (
    db().prepare("SELECT id,ts,kind,primary_id,secondary_id,summary,undone_at,post_version FROM merge_log ORDER BY ts DESC, rowid DESC LIMIT ?").all(limit) as (Omit<MergeRow, "undoable"> & { post_version: number })[]
  ).map((r) => ({ id: r.id, ts: r.ts, kind: r.kind, primary_id: r.primary_id, secondary_id: r.secondary_id, summary: r.summary, undone_at: r.undone_at, undoable: !r.undone_at }));
}

/**
 * Brings the removed lead back and returns every moved row. When the kept lead was edited after the merge its
 * current record is left alone (only the removed lead and the moved rows are restored); otherwise it is restored too.
 */
export function undoMerge(mergeId: unknown, now = new Date()) {
  const id = uuid.parse(mergeId);
  return transaction(() => {
    const row = db().prepare("SELECT * FROM merge_log WHERE id=?").get(id) as
      | { kind: string; primary_id: string; secondary_id: string; snapshot: string; post_version: number; undone_at: string | null }
      | undefined;
    if (!row) throw Error("Merge not found");
    if (row.undone_at) throw Error("This merge was already undone");
    if (row.kind === "contact") return undoContactMerge(id, row, now);
    const d = db();
    const s = JSON.parse(row.snapshot) as Snapshot;
    if (d.prepare("SELECT 1 FROM leads WHERE id=?").get(row.secondary_id)) throw Error("The removed lead already exists again");
    let primary: Lead;
    try {
      primary = get(row.primary_id);
    } catch {
      throw Error("The kept lead no longer exists, so this merge cannot be undone");
    }
    const untouched = primary.version === row.post_version;
    const secondary = JSON.parse(s.secondaryBody) as Lead;
    // the pitch link goes back only if the kept lead does not hold it now
    if (secondary.share && primary.share && primary.share.token === secondary.share.token && !untouched) delete secondary.share;
    // move rows back
    for (const t of moveTables) {
      const rows = s.moved[keyOf(t)];
      if (!rows?.length) continue;
      d.prepare(`UPDATE ${t.table} SET ${t.column}=? WHERE ${t.column}=? AND ${t.id} IN (${rows.map(() => "?").join(",")})`).run(row.secondary_id, row.primary_id, ...rows);
    }
    for (const table of s.soloMoved ?? []) d.prepare(`UPDATE ${table} SET lead_id=? WHERE lead_id=?`).run(row.secondary_id, row.primary_id);
    for (const { table, row: r } of s.soloDropped ?? []) {
      const cols = Object.keys(r);
      d.prepare(`INSERT OR IGNORE INTO ${table}(${cols.join(",")}) VALUES(${cols.map(() => "?").join(",")})`).run(...(cols.map((c) => r[c]) as (string | number | null)[]));
    }
    for (const o of s.messageOverrides) d.prepare("UPDATE messages SET sequence_id=?,step=? WHERE id=?").run(o.sequence_id, o.step, o.id);
    for (const f of s.fieldMoved) d.prepare("UPDATE field_values SET lead_id=? WHERE lead_id=? AND field_id=?").run(row.secondary_id, row.primary_id, f);
    for (const f of s.fieldDropped)
      d.prepare("INSERT OR IGNORE INTO field_values(lead_id,field_id,value) VALUES(?,?,?)").run(row.secondary_id, f.field_id, f.value);
    for (const q of s.seqMoved) d.prepare("UPDATE lead_sequences SET lead_id=? WHERE lead_id=? AND sequence_id=?").run(row.secondary_id, row.primary_id, q);
    for (const r of s.seqDropped) {
      const cols = Object.keys(r);
      d.prepare(`INSERT OR IGNORE INTO lead_sequences(${cols.join(",")}) VALUES(${cols.map(() => "?").join(",")})`).run(...(cols.map((c) => r[c]) as (string | number | null)[]));
    }
    for (const c of s.contactsCreated) d.prepare("DELETE FROM contacts WHERE id=? AND lead_id=?").run(c, row.primary_id);
    // the kept lead
    if (untouched) {
      // free the share token first: the kept lead may hold the removed lead's token
      d.prepare("UPDATE leads SET rev=?,token=?,body=? WHERE id=?").run(s.primaryRev, (JSON.parse(s.primaryBody) as Lead).share?.token ?? null, s.primaryBody, row.primary_id);
      syncIndex(d, JSON.parse(s.primaryBody) as Lead);
      // suppression added only because of the merge goes with it
      for (const k of s.suppressionAdded) d.prepare("DELETE FROM suppression WHERE key=?").run(k);
    }
    d.prepare("INSERT INTO leads(id,rev,token,body) VALUES(?,?,?,?)").run(secondary.id, s.secondaryRev, secondary.share?.token ?? null, JSON.stringify(secondary));
    syncIndex(d, secondary);
    d.prepare("DELETE FROM lead_aliases WHERE old_id=?").run(row.secondary_id);
    d.prepare("UPDATE merge_log SET undone_at=? WHERE id=?").run(now.toISOString(), id);
    record(row.primary_id, "merge", "Merge undone", now.toISOString());
    logSend("merge_undo", `Restored ${row.secondary_id} from ${row.primary_id}`, { leadId: row.primary_id }, now);
    return { restored: row.secondary_id, primaryRestored: untouched };
  });
}

// ---- contacts -------------------------------------------------------------------------------------------------

type ContactRow = { id: string; lead_id: string; name: string; role: string; email: string; phone: string; best_channel: string; timezone: string; is_primary: number; note: string; created_at: string; updated_at: string };
const contactColumns = ["id", "lead_id", "name", "role", "email", "phone", "best_channel", "timezone", "is_primary", "note", "created_at", "updated_at"] as const;

export function previewContactMerge(leadId: string, keepId: string, dropId: string) {
  const [keep, drop] = [keepId, dropId].map((cid) => {
    const r = db().prepare("SELECT * FROM contacts WHERE id=? AND lead_id=?").get(cid, leadId) as ContactRow | undefined;
    if (!r) throw Error("Contact not found for this lead");
    return r;
  });
  if (keep.id === drop.id) throw Error("Choose two different contacts");
  const result = { ...keep };
  for (const k of ["role", "email", "phone", "best_channel", "timezone", "note"] as const)
    if (!result[k] && drop[k]) result[k] = drop[k];
  result.is_primary = keep.is_primary || drop.is_primary ? 1 : 0;
  return { keep, drop, result };
}

export function mergeContacts(leadId: string, keepId: string, dropId: string, input: { confirm?: boolean } = {}, now = new Date()) {
  if (input.confirm !== true) throw Error("Review the preview and confirm the merge");
  return transaction(() => {
    const { keep, drop, result } = previewContactMerge(leadId, keepId, dropId);
    const d = db();
    const interactionIds = ids("SELECT id FROM interactions WHERE contact_id=?", drop.id);
    const taskIds = ids("SELECT id FROM tasks WHERE contact_id=?", drop.id);
    d.prepare("UPDATE contacts SET role=?,email=?,phone=?,best_channel=?,timezone=?,note=?,is_primary=?,updated_at=? WHERE id=?").run(
      result.role, result.email, result.phone, result.best_channel, result.timezone, result.note, result.is_primary, now.toISOString(), keep.id,
    );
    d.prepare("UPDATE interactions SET contact_id=? WHERE contact_id=?").run(keep.id, drop.id);
    d.prepare("UPDATE tasks SET contact_id=? WHERE contact_id=?").run(keep.id, drop.id);
    d.prepare("DELETE FROM contacts WHERE id=?").run(drop.id);
    const mergeId = randomUUID();
    d.prepare("INSERT INTO merge_log(id,ts,kind,primary_id,secondary_id,summary,snapshot,post_version) VALUES(?,?,'contact',?,?,?,?,0)").run(
      mergeId, now.toISOString(), leadId, drop.id, oneLine(`${drop.name} → ${keep.name}`, 200), JSON.stringify({ keep, drop, interactionIds, taskIds }),
    );
    record(leadId, "contact", `Contacts merged · ${drop.name} into ${keep.name}`, now.toISOString());
    return mergeId;
  });
}

function undoContactMerge(id: string, row: { primary_id: string; snapshot: string }, now: Date) {
  const d = db();
  const s = JSON.parse(row.snapshot) as { keep: ContactRow; drop: ContactRow; interactionIds: string[]; taskIds: string[] };
  if (!d.prepare("SELECT 1 FROM contacts WHERE id=?").get(s.keep.id)) throw Error("The kept contact no longer exists");
  d.prepare("UPDATE contacts SET role=?,email=?,phone=?,best_channel=?,timezone=?,note=?,is_primary=?,updated_at=? WHERE id=?").run(
    s.keep.role, s.keep.email, s.keep.phone, s.keep.best_channel, s.keep.timezone, s.keep.note, s.keep.is_primary, s.keep.updated_at, s.keep.id,
  );
  d.prepare(`INSERT OR IGNORE INTO contacts(${contactColumns.join(",")}) VALUES(${contactColumns.map(() => "?").join(",")})`).run(...contactColumns.map((c) => s.drop[c]));
  for (const i of s.interactionIds) d.prepare("UPDATE interactions SET contact_id=? WHERE id=?").run(s.drop.id, i);
  for (const t of s.taskIds) d.prepare("UPDATE tasks SET contact_id=? WHERE id=?").run(s.drop.id, t);
  d.prepare("UPDATE merge_log SET undone_at=? WHERE id=?").run(now.toISOString(), id);
  record(row.primary_id, "contact", `Contact merge undone · ${s.drop.name}`, now.toISOString());
  return { restored: s.drop.id, primaryRestored: true };
}

// ---- duplicate finder -----------------------------------------------------------------------------------------

export type DuplicateGroup = { reason: string; leads: { id: string; name: string; city: string; email: string; phone: string; stage: string }[] };
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Groups of leads that share an email, a phone number or a name plus city. Reads leads_index only. */
export function findDuplicates(limit = 50): DuplicateGroup[] {
  const rows = db().prepare("SELECT id,name,city,email,phone,stage FROM leads_index").all() as DuplicateGroup["leads"];
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r) ?? r;
    parent.set(x, r);
    return r;
  };
  for (const r of rows) parent.set(r.id, r.id);
  const reasons = new Map<string, Set<string>>();
  const link = (kind: string, key: string, byKey: Map<string, string>, id: string) => {
    const seen = byKey.get(key);
    if (seen === undefined) return byKey.set(key, id);
    const ra = find(seen), rb = find(id);
    if (ra !== rb) parent.set(rb, ra);
    const root = find(seen);
    (reasons.get(root) ?? reasons.set(root, new Set()).get(root)!).add(kind);
  };
  const byEmail = new Map<string, string>(), byPhone = new Map<string, string>(), byName = new Map<string, string>();
  for (const r of rows) {
    if (r.email) link("same email", r.email.toLowerCase(), byEmail, r.id);
    const p = r.phone.replace(/\D/g, "");
    if (p.length >= 7) link("same phone", p, byPhone, r.id);
    const n = norm(r.name);
    if (n && r.city) link("same name and city", n + "|" + norm(r.city), byName, r.id);
  }
  const groups = new Map<string, DuplicateGroup["leads"]>();
  for (const r of rows) {
    const root = find(r.id);
    groups.set(root, [...(groups.get(root) ?? []), r]);
  }
  const out: DuplicateGroup[] = [];
  for (const [root, leads] of groups) {
    if (leads.length < 2) continue;
    // reasons were recorded against whichever root existed at the time; collect over all members
    const why = new Set<string>();
    for (const [k, v] of reasons) if (find(k) === root) v.forEach((x) => why.add(x));
    out.push({ reason: [...why].sort().join(", ") || "similar details", leads: leads.slice(0, 10) });
  }
  return out.sort((x, y) => y.leads.length - x.leads.length || x.leads[0].name.localeCompare(y.leads[0].name)).slice(0, limit);
}
