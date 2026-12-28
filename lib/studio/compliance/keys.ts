import { createHmac, randomBytes } from "node:crypto";
import { db } from "../store";
import type { Profile } from "../model";
import type { Lead } from "../model";
import { leadKeys, type SuppressionKind } from "../messaging/suppression";

/** The installation's secret for hashing tombstone keys (created by migration 100). */
export function salt() {
  const row = db().prepare("SELECT value FROM studio_settings WHERE name='compliance_salt'").get() as { value: string } | undefined;
  if (row) return row.value;
  const v = randomBytes(32).toString("hex");
  db().prepare("INSERT OR IGNORE INTO studio_settings(name,value) VALUES('compliance_salt',?)").run(v);
  return (db().prepare("SELECT value FROM studio_settings WHERE name='compliance_salt'").get() as { value: string }).value;
}
export const hashKey = (kind: string, key: string, s = salt()) => createHmac("sha256", s).update(`${kind}:${key}`).digest("hex");

/** Email and phone keys of a profile (domains are not personal and would block unrelated people). */
export function personKeys(p: Profile): { kind: Exclude<SuppressionKind, "domain">; key: string }[] {
  return leadKeys({ profile: p } as Lead).filter((k): k is { kind: "email" | "phone"; key: string } => k.kind !== "domain");
}
