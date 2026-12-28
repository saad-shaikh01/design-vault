import { randomBytes } from "node:crypto";
import { db } from "../store";
import { audit, type Actor } from "../team/audit";
import { newToken, safeEqual, sha256 } from "../team/crypto";

/** Read-only scopes. `leads:contacts` is separate so a key can see leads without their email and phone. */
export const SCOPES = ["leads:read", "leads:contacts", "messages:read"] as const;
export type Scope = (typeof SCOPES)[number];
export const scopeHelp: Record<Scope, string> = {
  "leads:read": "Lead names, stage, score, city, industry, tags and dates",
  "leads:contacts": "Adds email, phone and website of leads (needs leads:read)",
  "messages:read": "Message status and timing, never the message text",
};
export type KeyView = { id: string; name: string; prefix: string; scopes: Scope[]; createdAt: string; expiresAt: string | null; lastUsedAt: string | null; revoked: boolean };
type Row = { id: string; name: string; scopes: string; created_at: string; expires_at: string | null; last_used_at: string | null; revoked_at: string | null };
const view = (r: Row): KeyView => ({
  id: r.id,
  name: r.name,
  prefix: `dvk_${r.id}_…`,
  scopes: (JSON.parse(r.scopes) as Scope[]).filter((s) => (SCOPES as readonly string[]).includes(s)),
  createdAt: r.created_at,
  expiresAt: r.expires_at,
  lastUsedAt: r.last_used_at,
  revoked: !!r.revoked_at,
});

/** The full key is returned once, here. Only a SHA-256 of its secret half is stored (the secret is 256 random bits). */
export function createKey(actor: Actor, input: { name: string; scopes: string[]; days?: number }, now = new Date()) {
  const name = String(input.name ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 60);
  if (!name) throw Error("Give the key a name");
  const scopes = [...new Set(input.scopes)].filter((s): s is Scope => (SCOPES as readonly string[]).includes(s));
  if (!scopes.length) throw Error("Choose at least one scope");
  if (scopes.includes("leads:contacts") && !scopes.includes("leads:read")) throw Error("leads:contacts needs leads:read");
  const days = input.days ? Math.min(730, Math.max(1, Math.floor(input.days))) : 0;
  const id = randomBytes(6).toString("hex");
  const secret = newToken(32);
  db()
    .prepare("INSERT INTO api_keys(id,name,secret_hash,scopes,created_by,created_at,expires_at) VALUES(?,?,?,?,?,?,?)")
    .run(id, name, sha256(secret), JSON.stringify(scopes), actor.id, now.toISOString(), days ? new Date(now.getTime() + days * 86_400_000).toISOString() : null);
  audit(actor, "apikey.create", id, `${name} · ${scopes.join(" ")}`, "", now);
  return { id, key: `dvk_${id}_${secret}`, name, scopes };
}
export const listKeys = (): KeyView[] => (db().prepare("SELECT id,name,scopes,created_at,expires_at,last_used_at,revoked_at FROM api_keys ORDER BY created_at DESC").all() as Row[]).map(view);
export function revokeKey(actor: Actor, id: string, now = new Date()) {
  const r = db().prepare("UPDATE api_keys SET revoked_at=? WHERE id=? AND revoked_at IS NULL").run(now.toISOString(), id);
  if (!r.changes) throw Error("That key cannot be revoked");
  audit(actor, "apikey.revoke", id, "", "", now);
}

export type KeyAuth = { ok: true; id: string; scopes: Scope[] } | { ok: false; status: 401 | 403; error: string };
const KEY = /^dvk_([a-f0-9]{12})_([A-Za-z0-9_-]{40,60})$/;
/** Checks `Authorization: Bearer dvk_<id>_<secret>`. Unknown, revoked, expired and wrong keys all answer the same 401. */
export function authKey(req: Request, need: Scope | undefined, now = new Date()): KeyAuth {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  const k = m && KEY.exec(m[1]);
  const bad = { ok: false, status: 401, error: "Invalid or missing API key" } as const;
  if (!k) return bad;
  const row = db().prepare("SELECT id,name,secret_hash,scopes,created_at,expires_at,last_used_at,revoked_at FROM api_keys WHERE id=?").get(k[1]) as (Row & { secret_hash: string }) | undefined;
  // compare against a hash even when the id is unknown so timing does not reveal which ids exist
  const same = safeEqual(sha256(k[2]), row?.secret_hash ?? sha256("x"));
  if (!row || !same || row.revoked_at || (row.expires_at && Date.parse(row.expires_at) <= now.getTime())) return bad;
  const v = view(row);
  if (need && !v.scopes.includes(need)) return { ok: false, status: 403, error: `This key lacks the ${need} scope` };
  if (!row.last_used_at || now.getTime() - Date.parse(row.last_used_at) > 60_000)
    db().prepare("UPDATE api_keys SET last_used_at=? WHERE id=?").run(now.toISOString(), row.id);
  return { ok: true, id: row.id, scopes: v.scopes };
}
