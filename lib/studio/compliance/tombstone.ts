import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../store";
import type { Profile } from "../model";
import { suppressedBy } from "../messaging/suppression";
import { hashKey, personKeys, salt } from "./keys";

export type Screen = { ok: true } | { ok: false; reason: "erased" | "do_not_contact"; detail: string };

/** Hash of every email and phone of a person that must never be re-added. */
export function addTombstones(profile: Profile, requestId: string, now = new Date()) {
  const ins = db().prepare("INSERT OR IGNORE INTO tombstones(hash,kind,created_at,request_id) VALUES(?,?,?,?)");
  const hashes: { hash: string; kind: string }[] = [];
  for (const k of personKeys(profile)) {
    const hash = hashKey(k.kind, k.key);
    ins.run(hash, k.kind, now.toISOString(), requestId);
    hashes.push({ hash, kind: k.kind });
  }
  return hashes;
}
export const tombstoneCount = () => (db().prepare("SELECT COUNT(*) n FROM tombstones").get() as { n: number }).n;

/**
 * Whether profiles may be added: they must not match an erasure tombstone or the do-not-contact list.
 * `screener()` reads the table sizes once, so bulk imports of thousands of rows do not query per profile when both lists are empty.
 */
export function screener() {
  const tombs = tombstoneCount() > 0;
  const supp = (db().prepare("SELECT COUNT(*) n FROM suppression").get() as { n: number }).n > 0;
  const q = tombs ? db().prepare("SELECT 1 FROM tombstones WHERE hash=?") : undefined;
  return (p: Profile): Screen => {
    if (q) {
      for (const k of personKeys(p)) if (q.get(hashKey(k.kind, k.key))) return { ok: false, reason: "erased", detail: `${k.kind} of a person who asked to be erased` };
    }
    if (supp) {
      const hit = suppressedBy({ profile: p } as never);
      if (hit) return { ok: false, reason: "do_not_contact", detail: `${hit.kind} is on the do-not-contact list` };
    }
    return { ok: true };
  };
}
export const screenProfile = (p: Profile): Screen => screener()(p);
/** Preview for imports and discovery: which rows would be skipped, without naming the person's data. */
export function screenProfiles(profiles: Profile[]) {
  const blocked: { index: number; reason: "erased" | "do_not_contact"; detail: string }[] = [];
  const screen = screener();
  profiles.forEach((p, index) => {
    const s = screen(p);
    if (!s.ok) blocked.push({ index, reason: s.reason, detail: s.detail });
  });
  return blocked;
}

/** Erasure ledger: hashes of erased people, kept next to the database so a restored older backup can be cleaned again. */
const dir = () => process.env.STUDIO_DIR || ".studio";
export const ledgerPath = () => join(dir(), "erasure-ledger.jsonl");
export function appendLedger(hashes: { hash: string; kind: string }[], now = new Date()) {
  if (!hashes.length) return;
  mkdirSync(dir(), { recursive: true, mode: 0o700 });
  const f = ledgerPath();
  const fresh = !existsSync(f);
  let out = fresh ? JSON.stringify({ salt: salt() }) + "\n" : "";
  for (const h of hashes) out += JSON.stringify({ h: h.hash, k: h.kind, t: now.toISOString() }) + "\n";
  appendFileSync(f, out, { mode: 0o600 });
  try {
    chmodSync(f, 0o600);
  } catch {
    /* best effort on Windows */
  }
}
export function readLedger() {
  const f = ledgerPath();
  if (!existsSync(f)) return { salt: "", hashes: [] as { h: string; k: string }[] };
  let s = "";
  const hashes: { h: string; k: string }[] = [];
  for (const line of readFileSync(f, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line);
      if (o.salt) s = o.salt;
      else if (o.h) hashes.push({ h: o.h, k: o.k });
    } catch {
      /* skip a damaged line */
    }
  }
  return { salt: s, hashes };
}
