import { createHash, randomUUID } from "node:crypto";
import { db, get, transaction } from "../store";
import { dropIndex } from "../index-sync";
import type { Lead } from "../model";
import { listBackups } from "../backup/backup";
import { audit, leadRef } from "./audit";
import { personKeys, salt } from "./keys";
import { leadTables } from "./tables";
import { addTombstones, appendLedger } from "./tombstone";

export type TableCount = { table: string; rows: number };
export type ErasePreview = {
  leadId: string;
  name: string;
  counts: TableCount[];
  total: number;
  /** What stays after erasure. */
  keeps: string[];
  backups: { count: number; note: string };
  /** Proves the owner saw this preview of this lead in this state. */
  token: string;
};

const q = (s: string) => `"${s.replaceAll('"', '""')}"`;
const count = (sql: string, ...args: (string | number)[]) => (db().prepare(sql).get(...args) as { n: number }).n;

function emailsAndPhones(l: Lead) {
  const keys = personKeys(l.profile);
  return {
    emails: keys.filter((k) => k.kind === "email").map((k) => k.key),
    phones: keys.filter((k) => k.kind === "phone").map((k) => k.key),
  };
}
function counts(l: Lead): TableCount[] {
  const { emails, phones } = emailsAndPhones(l);
  const out: TableCount[] = [
    { table: "leads", rows: count("SELECT COUNT(*) n FROM leads WHERE id=?", l.id) },
    { table: "leads_index", rows: count("SELECT COUNT(*) n FROM leads_index WHERE id=?", l.id) },
    { table: "leads_fts", rows: count("SELECT COUNT(*) n FROM leads_fts WHERE id=?", l.id) },
    { table: "assets", rows: count("SELECT COUNT(*) n FROM assets WHERE lead=?", l.id) },
  ];
  for (const t of leadTables()) out.push({ table: t.table, rows: count(`SELECT COUNT(*) n FROM ${q(t.table)} WHERE ${q(t.column)}=?`, l.id) });
  out.push({ table: "send_log", rows: count("SELECT COUNT(*) n FROM send_log WHERE lead_id=?", l.id) });
  let bounces = count("SELECT COUNT(*) n FROM bounces WHERE lead_id=?", l.id);
  for (const e of emails) bounces += count("SELECT COUNT(*) n FROM bounces WHERE lead_id IS NOT ? AND lower(email)=?", l.id, e);
  out.push({ table: "bounces", rows: bounces });
  let un = 0;
  for (const k of [...emails, ...phones]) un += count("SELECT COUNT(*) n FROM inbox_unmatched WHERE lower(from_addr)=? OR replace(replace(from_addr,'+',''),' ','')=?", k, k);
  out.push({ table: "inbox_unmatched", rows: un });
  if (l.share) out.push({ table: "counters", rows: count("SELECT COUNT(*) n FROM counters WHERE token=?", l.share.token) });
  let supp = 0;
  for (const k of [...emails, ...phones]) supp += count("SELECT COUNT(*) n FROM suppression WHERE key=?", k);
  out.push({ table: "suppression (this person's email/phone entries)", rows: supp });
  return out.filter((c) => c.rows > 0 || ["leads", "messages", "activity"].includes(c.table));
}
const tokenFor = (l: Lead, c: TableCount[]) =>
  createHash("sha256").update(salt() + l.id + l.version + JSON.stringify(c)).digest("hex").slice(0, 32);

export function backupNote() {
  let n = 0;
  try {
    n = listBackups().length;
  } catch {
    n = 0;
  }
  return {
    count: n,
    note:
      "Backups and database snapshots made before this erasure still contain this person. Studio never edits or deletes backup files. Delete the ones you no longer need from the backup folder, and note that restoring an older backup brings the person back until you run “Re-apply erasures”.",
  };
}

export function previewErase(leadId: string): ErasePreview {
  const l = get(leadId);
  const c = counts(l);
  return {
    leadId,
    name: l.profile.name,
    counts: c,
    total: c.reduce((a, x) => a + x.rows, 0),
    keeps: [
      "A keyed hash of the person's email and phone, so they are never added or contacted again (no name, no text).",
      "An audit entry with counts only and a short non-reversible reference.",
      "Domain-level do-not-contact entries and anonymised delivery log lines (action, time, channel; no person, no text).",
    ],
    backups: backupNote(),
    token: tokenFor(l, c),
  };
}

export type EraseResult = { leadId: string; deleted: TableCount[]; tombstones: number; checkpointed: boolean };

/** Deletes everything held about one lead. Only call after the owner confirmed the preview (`token`). */
export function eraseLead(leadId: string, token: string, opts: { reason?: string; now?: Date; requestId?: string } = {}): EraseResult {
  const now = opts.now ?? new Date();
  const l = get(leadId);
  const c = counts(l);
  if (!token || token !== tokenFor(l, c)) throw Error("The lead changed since the preview. Preview again before erasing.");
  const requestId = opts.requestId ?? randomUUID();
  const { emails, phones } = emailsAndPhones(l);
  const d = db();
  d.exec("PRAGMA secure_delete=ON");
  let hashes: { hash: string; kind: string }[] = [];
  transaction(() => {
    hashes = addTombstones(l.profile, requestId, now);
    // the person's own entries move from readable keys to the hash; domain entries are not personal and stay
    for (const k of [...emails, ...phones]) d.prepare("DELETE FROM suppression WHERE key=?").run(k);
    dropIndex(d, leadId);
    for (const t of leadTables()) d.prepare(`DELETE FROM ${q(t.table)} WHERE ${q(t.column)}=?`).run(leadId);
    d.prepare("DELETE FROM assets WHERE lead=?").run(leadId);
    if (l.share) d.prepare("DELETE FROM counters WHERE token=?").run(l.share.token);
    d.prepare("DELETE FROM bounces WHERE lead_id=?").run(leadId);
    for (const e of emails) d.prepare("DELETE FROM bounces WHERE lower(email)=?").run(e);
    for (const k of [...emails, ...phones])
      d.prepare("DELETE FROM inbox_unmatched WHERE lower(from_addr)=? OR replace(replace(from_addr,'+',''),' ','')=?").run(k, k);
    // send_log is append-only: lift its guard for this transaction only, anonymise the lines, restore the guard
    const triggers = d.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND tbl_name='send_log' AND sql IS NOT NULL").all() as { sql: string }[];
    d.exec("DROP TRIGGER IF EXISTS send_log_no_update; DROP TRIGGER IF EXISTS send_log_no_delete;");
    d.prepare("UPDATE send_log SET lead_id=NULL,message_id=NULL,detail='[erased]' WHERE lead_id=?").run(leadId);
    for (const t of triggers) d.exec(t.sql);
    if (!d.prepare("DELETE FROM leads WHERE id=?").run(leadId).changes) throw Error("Lead not found");
    audit("erase", leadRef(leadId), { requestId, reason: opts.reason ?? "owner request", rows: c.reduce((a, x) => a + x.rows, 0), tombstones: hashes.length }, now);
  });
  appendLedger(hashes, now);
  let checkpointed = true;
  try {
    d.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } catch {
    checkpointed = false;
  }
  return { leadId, deleted: c, tombstones: hashes.length, checkpointed };
}
