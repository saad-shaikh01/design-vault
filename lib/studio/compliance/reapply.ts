import { all, db } from "../store";
import { audit } from "./audit";
import { eraseLead, previewErase } from "./erase";
import { hashKey, personKeys, salt } from "./keys";
import { readLedger } from "./tombstone";

/**
 * After restoring an older backup, people erased since then are back. This reads the erasure ledger kept beside the
 * database (hashes only) and erases them again. Dry run unless `confirm`.
 */
export function reapplyErasures(opts: { confirm?: boolean; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const ledger = readLedger();
  if (!ledger.hashes.length) return { ledger: 0, matches: 0, erased: 0, dryRun: !opts.confirm, note: "The erasure ledger is empty or missing." };
  const sameSalt = !ledger.salt || ledger.salt === salt();
  if (!sameSalt) return { ledger: ledger.hashes.length, matches: 0, erased: 0, dryRun: !opts.confirm, note: "The ledger was written with a different installation key and cannot be matched." };
  const set = new Set(ledger.hashes.map((h) => h.h));
  const ins = db().prepare("INSERT OR IGNORE INTO tombstones(hash,kind,created_at,request_id) VALUES(?,?,?,'ledger')");
  if (opts.confirm) for (const h of ledger.hashes) ins.run(h.h, h.k, now.toISOString());
  const matches = all().filter((l) => personKeys(l.profile).some((k) => set.has(hashKey(k.kind, k.key))));
  let erased = 0;
  if (opts.confirm)
    for (const l of matches) {
      eraseLead(l.id, previewErase(l.id).token, { reason: "ledger re-apply", now });
      erased++;
    }
  if (opts.confirm) audit("reapply", "", { ledger: ledger.hashes.length, erased }, now);
  return { ledger: ledger.hashes.length, matches: matches.length, erased, dryRun: !opts.confirm, note: "" };
}
