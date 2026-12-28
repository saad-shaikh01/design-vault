import { db } from "../store";
import type { Lead } from "../model";
import { getSettings } from "./settings";
import { normalisePhone } from "./whatsapp";

export type SuppressionKind = "email" | "phone" | "domain";
export type SuppressionRow = {
  key: string;
  kind: SuppressionKind;
  reason: string;
  created_at: string;
};

const digits = (v: string) => v.replace(/\D/g, "");
/** Normalised key for an entry, or throws when the value does not fit the kind. */
export function normaliseKey(kind: SuppressionKind, value: string) {
  const v = value.trim().toLowerCase();
  if (kind === "email") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw Error("Enter a valid email address");
    return v;
  }
  if (kind === "phone") {
    const d = digits(v);
    if (d.length < 7) throw Error("Enter a phone number with at least 7 digits");
    return d;
  }
  const d = v.replace(/^@/, "");
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) throw Error("Enter a domain such as example.com");
  return d;
}

/** The key an entry is stored under (a phone typed in national format becomes E.164 digits so it matches at send time). */
export function suppressionKey(kind: SuppressionKind, value: string) {
  let key = normaliseKey(kind, value);
  if (kind === "phone") {
    const p = normalisePhone(value, getSettings().defaultCountry);
    if (p.ok) key = p.digits;
  }
  return key;
}

export function addSuppression(
  kind: SuppressionKind,
  value: string,
  reason = "",
  now = new Date(),
) {
  const key = suppressionKey(kind, value);
  db()
    .prepare(
      "INSERT INTO suppression(key,kind,reason,created_at) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET reason=excluded.reason,kind=excluded.kind",
    )
    .run(key, kind, reason.slice(0, 200), now.toISOString());
  return key;
}
export function removeSuppression(key: string) {
  if (!db().prepare("DELETE FROM suppression WHERE key=?").run(key).changes)
    throw Error("Entry not found");
}
export const listSuppression = () =>
  db()
    .prepare("SELECT key,kind,reason,created_at FROM suppression ORDER BY created_at DESC, key")
    .all() as SuppressionRow[];

/** Keys that identify a lead: email, phone digits and the email's domain. */
export function leadKeys(l: Lead) {
  const keys: { key: string; kind: SuppressionKind }[] = [];
  const email = l.profile.email.trim().toLowerCase();
  if (email) keys.push({ key: email, kind: "email" });
  const phone = digits(l.profile.phone);
  if (phone.length >= 7) keys.push({ key: phone, kind: "phone" });
  const e164 = normalisePhone(l.profile.phone, getSettings().defaultCountry);
  if (e164.ok && e164.digits !== phone) keys.push({ key: e164.digits, kind: "phone" });
  const domain = email.split("@")[1];
  if (domain) keys.push({ key: domain, kind: "domain" });
  return keys;
}
/** The matching suppression entry, if any (checked at send time, not only at draft time). */
export function suppressedBy(l: Lead) {
  const keys = leadKeys(l);
  if (!keys.length) return undefined;
  return db()
    .prepare(
      `SELECT key,kind,reason,created_at FROM suppression WHERE key IN (${keys.map(() => "?").join(",")}) LIMIT 1`,
    )
    .get(...keys.map((k) => k.key)) as SuppressionRow | undefined;
}
