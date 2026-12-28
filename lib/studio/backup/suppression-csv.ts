import { transaction } from "../store";
import { listSuppression, suppressionKey, addSuppression, type SuppressionKind } from "../messaging/suppression";
import { logSend } from "../messaging/log";
import { cell } from "../analytics/metrics";

export const MAX_IMPORT_ROWS = 20_000;

export function suppressionCsv() {
  const head = "key,kind,reason,created_at";
  const rows = listSuppression().map((r) => [r.key, r.kind, r.reason, r.created_at].map(cell).join(","));
  return [head, ...rows].join("\r\n") + "\r\n";
}

/** RFC 4180 style parser: quoted cells, doubled quotes, CRLF or LF, embedded newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += c;
    } else if (c === '"' && cur === "") quoted = true;
    else if (c === ",") {
      row.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cur);
      cur = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const guess = (v: string): SuppressionKind => (v.includes("@") ? "email" : /^[+\d][\d\s().-]{6,}$/.test(v.trim()) ? "phone" : "domain");
/** Undo the apostrophe that exports put in front of cells that look like formulas. */
const unguard = (v: string) => v.replace(/^'(?=[=+\-@\t\r])/, "");

export type ImportReport = {
  dryRun: boolean;
  added: number;
  updated: number;
  unchanged: number;
  skipped: { line: number; reason: string }[];
};

/**
 * Adds entries to the suppression list from CSV text (columns key|email|phone|domain|value, optional kind and
 * reason; a header row is optional). Import only ever adds or refreshes a reason: it cannot remove anybody.
 */
export function importSuppression(text: string, opts: { dryRun?: boolean } = {}, now = new Date()): ImportReport {
  const rows = parseCsv(text);
  if (rows.length > MAX_IMPORT_ROWS + 1) throw Error(`At most ${MAX_IMPORT_ROWS} rows per import`);
  const first = rows[0]?.map((c) => c.trim().toLowerCase()) ?? [];
  const header = first.some((c) => ["key", "email", "phone", "domain", "value", "address"].includes(c));
  const at = (name: string[]) => (header ? first.findIndex((c) => name.includes(c)) : -1);
  const iKey = header ? Math.max(at(["key", "email", "phone", "domain", "value", "address"]), 0) : 0;
  const iKind = header ? at(["kind", "type"]) : 1;
  const iReason = header ? at(["reason", "note"]) : 2;
  const report: ImportReport = { dryRun: !!opts.dryRun, added: 0, updated: 0, unchanged: 0, skipped: [] };
  const exists = new Map(listSuppression().map((r) => [r.key, r.reason]));
  const body = header ? rows.slice(1) : rows;
  const run = () =>
    body.forEach((cells, n) => {
      const line = n + 1 + (header ? 1 : 0);
      const raw = unguard((cells[iKey] ?? "").trim());
      if (!raw) return;
      const kindCell = (iKind >= 0 ? cells[iKind] ?? "" : "").trim().toLowerCase();
      const kind = (["email", "phone", "domain"] as const).find((k) => k === kindCell) ?? guess(raw);
      const given = (iReason >= 0 ? cells[iReason] ?? "" : "").trim().slice(0, 200);
      let key: string;
      try {
        key = suppressionKey(kind, raw);
      } catch (e) {
        report.skipped.push({ line, reason: e instanceof Error ? e.message : "Invalid entry" });
        return;
      }
      const before = exists.get(key);
      // an empty reason never overwrites the one already stored
      const reason = given || (before ?? "Imported");
      if (before === undefined) report.added++;
      else if (before !== reason) report.updated++;
      else {
        report.unchanged++;
        return;
      }
      exists.set(key, reason);
      if (!opts.dryRun) addSuppression(kind, raw, reason, now);
    });
  if (opts.dryRun) run();
  else {
    transaction(run);
    logSend("suppression_import", `${report.added} added, ${report.updated} updated, ${report.skipped.length} skipped`, {}, now);
  }
  return report;
}
