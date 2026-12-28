import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { db, get } from "../store";
import { audit, leadRef } from "./audit";
import { getConsent, consentHistory } from "./consent";
import { personKeys } from "./keys";
import { childTables, leadTables } from "./tables";

const q = (s: string) => `"${s.replaceAll('"', '""')}"`;
const MAX_FILES_BYTES = 8 * 1024 * 1024;

export const exportDir = () => join(process.env.STUDIO_DIR || ".studio", "exports");
const NAME = /^lead-export-[a-f0-9]{12}-\d{8}T\d{6}Z\.json$/;
export type ExportInfo = { name: string; bytes: number; createdAt: string };

/** What an export would contain, as counts. No personal data. */
export function previewExport(leadId: string) {
  const l = get(leadId);
  const tables = [
    ...leadTables().map((t) => ({
      table: t.table,
      rows: (db().prepare(`SELECT COUNT(*) n FROM ${q(t.table)} WHERE ${q(t.column)}=?`).get(leadId) as { n: number }).n,
    })),
    ...childTables().map((c) => ({
      table: c.table,
      rows: (db().prepare(`SELECT COUNT(*) n FROM ${q(c.table)} WHERE ${q(c.fk)} IN (SELECT id FROM ${q(c.parent)} WHERE lead_id=?)`).get(leadId) as { n: number }).n,
    })),
  ];
  const files = db().prepare("SELECT COUNT(*) n, COALESCE(SUM(length(data)),0) b FROM assets WHERE lead=?").get(leadId) as { n: number; b: number };
  return {
    leadId,
    name: l.profile.name,
    tables: tables.filter((t) => t.rows),
    files: { count: files.n, bytes: files.b, embedded: files.b <= MAX_FILES_BYTES },
    destination: exportDir(),
    note: "The file is written on this server only, readable by you, and is never uploaded. It contains personal data: store or delete it carefully.",
  };
}

/** Builds the data bundle in memory. Share and unsubscribe tokens are credentials, not the person's data, and are left out. */
export function buildExport(leadId: string, now = new Date()) {
  const l = get(leadId);
  const { views, opens, ...body } = l;
  const lead = JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
  if (lead.share && typeof lead.share === "object") (lead.share as Record<string, unknown>).token = "[withheld]";
  const rows: Record<string, unknown[]> = {};
  for (const t of leadTables()) {
    const r = db().prepare(`SELECT * FROM ${q(t.table)} WHERE ${q(t.column)}=?`).all(leadId) as Record<string, unknown>[];
    if (!r.length) continue;
    // public link tokens are credentials, not the person's data: withheld like the share and unsubscribe tokens
    rows[t.table] = ["unsubscribe_tokens", "proposals", "invoices"].includes(t.table) ? r.map(({ token, ...rest }) => (void token, rest)) : r;
  }
  for (const c of childTables()) {
    const r = db()
      .prepare(`SELECT * FROM ${q(c.table)} WHERE ${q(c.fk)} IN (SELECT id FROM ${q(c.parent)} WHERE lead_id=?)`)
      .all(leadId) as Record<string, unknown>[];
    if (r.length) rows[c.table] = r.map(({ storage_key, token_hash, ...rest }) => (void storage_key, void token_hash, rest));
  }
  const keys = personKeys(l.profile).map((k) => k.key);
  const assets = db().prepare("SELECT id,data FROM assets WHERE lead=?").all(leadId) as { id: string; data: Uint8Array }[];
  const total = assets.reduce((a, x) => a + x.data.byteLength, 0);
  const names = new Map(l.files.map((f) => [f.id, f.name]));
  return {
    exportedAt: now.toISOString(),
    format: "studio-lead-export/1",
    notice: "Contains personal data. Local copy only. Share tokens and unsubscribe tokens are withheld.",
    lead,
    counters: { views, opens },
    consent: getConsent(leadId),
    consentHistory: consentHistory(leadId),
    tables: rows,
    deliveryLog: db().prepare("SELECT ts,channel,action,detail FROM send_log WHERE lead_id=? ORDER BY id").all(leadId),
    bounces: db()
      .prepare("SELECT ts,email,kind,detail FROM bounces WHERE lead_id=? OR lower(email) IN (" + (keys.length ? keys.map(() => "?").join(",") : "''") + ")")
      .all(leadId, ...keys),
    files: assets.map((a) => ({
      id: a.id,
      name: names.get(a.id) ?? "",
      bytes: a.data.byteLength,
      sha256: createHash("sha256").update(a.data).digest("hex"),
      ...(total <= MAX_FILES_BYTES && { base64: Buffer.from(a.data).toString("base64") }),
    })),
  };
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
/** Writes the export to the private exports folder (0700 folder, 0600 file). Returns the file name only. */
export function writeExport(leadId: string, now = new Date()): ExportInfo {
  const data = buildExport(leadId, now);
  const dir = exportDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const name = `lead-export-${leadRef(leadId)}-${stamp(now)}.json`;
  const file = join(dir, name);
  writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 });
  try {
    chmodSync(file, 0o600);
    chmodSync(dir, 0o700);
  } catch {
    /* best effort on Windows */
  }
  audit("export", leadRef(leadId), { file: name, tables: Object.keys(data.tables).length }, now);
  return { name, bytes: statSync(file).size, createdAt: now.toISOString() };
}
export function listExports(): ExportInfo[] {
  const dir = exportDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => NAME.test(n))
    .map((n) => {
      const s = statSync(join(dir, n));
      return { name: n, bytes: s.size, createdAt: s.mtime.toISOString() };
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
export function exportPath(name: string) {
  const n = basename(String(name));
  if (n !== name || !NAME.test(n)) throw Error("Unknown export file");
  const f = join(exportDir(), n);
  if (!existsSync(f)) throw Error("Export file not found");
  return f;
}
export function deleteExport(name: string, now = new Date()) {
  unlinkSync(exportPath(name));
  audit("export-deleted", name.split("-")[2] ?? "", { file: name }, now);
}
