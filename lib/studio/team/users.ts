import { randomUUID } from "node:crypto";
import { db, transaction } from "../store";
import { dummyHash, hashPassword, newToken, safeEqual, sha256, verifyPassword } from "./crypto";
import { assignable, type Role } from "./roles";
import { audit, type Actor } from "./audit";

/** What leaves the server about a user. The password hash is never part of it. */
export type PublicUser = {
  id: string;
  email: string;
  name: string;
  role: Exclude<Role, "owner">;
  disabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
};
type Row = { id: string; email: string; name: string; role: PublicUser["role"]; disabled: number; created_at: string; last_login_at: string | null };
const pub = (r: Row): PublicUser => ({ id: r.id, email: r.email, name: r.name, role: r.role, disabled: !!r.disabled, createdAt: r.created_at, lastLoginAt: r.last_login_at });
const COLS = "id,email,name,role,disabled,created_at,last_login_at";

export const SESSION_HOURS = 12;
export const INVITE_HOURS = 72;
const MAX_INVITE_HOURS = 24 * 14;
const emailOk = (e: string) => /^[^\s@<>"',;]{1,64}@[^\s@<>"',;]{1,190}\.[^\s@<>"',;]{2,}$/.test(e) && e.length <= 254;
const cleanName = (n: unknown) => String(n ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 80);

export const listUsers = (): PublicUser[] => (db().prepare(`SELECT ${COLS} FROM users ORDER BY created_at`).all() as Row[]).map(pub);
export const userCount = () => (db().prepare("SELECT COUNT(*) n FROM users").get() as { n: number }).n;

// ---- invitations ---------------------------------------------------------------------------------
export type InvitationView = { id: string; email: string; role: string; createdAt: string; expiresAt: string; status: "pending" | "used" | "revoked" | "expired" };
const invStatus = (r: { used_at: string | null; revoked_at: string | null; expires_at: string }, now: Date) =>
  r.used_at ? "used" : r.revoked_at ? "revoked" : Date.parse(r.expires_at) <= now.getTime() ? "expired" : "pending";

/**
 * Creates a single-use invitation. Only sales and viewer can be invited (the owner role is never invitable), the
 * token is 256 random bits, shown once, stored only as a hash, and expires (default 72 h, at most 14 days).
 */
export function createInvitation(actor: Actor, input: { email: string; role: string; hours?: number }, now = new Date()) {
  const email = String(input.email ?? "").trim().toLowerCase();
  if (!emailOk(email)) throw Error("Enter a valid email address");
  if (!(assignable as readonly string[]).includes(input.role)) throw Error("Role must be sales or viewer");
  const hours = Math.min(MAX_INVITE_HOURS, Math.max(1, Math.floor(Number(input.hours) || INVITE_HOURS)));
  if (db().prepare("SELECT 1 FROM users WHERE email=?").get(email)) throw Error("A user with that email already exists");
  if (
    db()
      .prepare("SELECT 1 FROM invitations WHERE email=? AND used_at IS NULL AND revoked_at IS NULL AND expires_at>?")
      .get(email, now.toISOString())
  )
    throw Error("That email already has a pending invitation. Revoke it first.");
  const token = newToken(32);
  const id = randomUUID();
  db()
    .prepare("INSERT INTO invitations(id,token_hash,email,role,created_by,created_at,expires_at) VALUES(?,?,?,?,?,?,?)")
    .run(id, sha256(token), email, input.role, actor.id, now.toISOString(), new Date(now.getTime() + hours * 3_600_000).toISOString());
  audit(actor, "invitation.create", email, `role ${input.role}, ${hours} h`, "", now);
  return { id, token, expiresAt: new Date(now.getTime() + hours * 3_600_000).toISOString() };
}
export function listInvitations(now = new Date()): InvitationView[] {
  const rows = db().prepare("SELECT id,email,role,created_at,expires_at,used_at,revoked_at FROM invitations ORDER BY created_at DESC LIMIT 100").all() as {
    id: string; email: string; role: string; created_at: string; expires_at: string; used_at: string | null; revoked_at: string | null;
  }[];
  return rows.map((r) => ({ id: r.id, email: r.email, role: r.role, createdAt: r.created_at, expiresAt: r.expires_at, status: invStatus(r, now) }));
}
export function revokeInvitation(actor: Actor, id: string, now = new Date()) {
  const r = db().prepare("UPDATE invitations SET revoked_at=? WHERE id=? AND used_at IS NULL AND revoked_at IS NULL").run(now.toISOString(), id);
  if (!r.changes) throw Error("That invitation cannot be revoked");
  audit(actor, "invitation.revoke", id, "", "", now);
}
/** Public check used by the accept page: says only whether the link works and for whom. */
export function inspectInvitation(token: string, now = new Date()) {
  if (typeof token !== "string" || token.length < 40 || token.length > 100) return null;
  const r = db().prepare("SELECT email,role,used_at,revoked_at,expires_at FROM invitations WHERE token_hash=?").get(sha256(token)) as
    { email: string; role: string; used_at: string | null; revoked_at: string | null; expires_at: string } | undefined;
  if (!r || invStatus(r, now) !== "pending") return null;
  return { email: r.email, role: r.role };
}
/**
 * Accepting consumes the invitation in the same transaction that creates the account, so two parallel requests
 * can never both succeed. The role comes from the stored invitation, never from the request.
 */
export function acceptInvitation(token: string, input: { name: string; password: string }, now = new Date()): PublicUser {
  const name = cleanName(input.name);
  if (!name) throw Error("Enter your name");
  const hash = hashPassword(String(input.password ?? "")); // validates length before any state change
  if (typeof token !== "string" || token.length < 40 || token.length > 100) throw Error("This invitation link is not valid");
  return transaction(() => {
    const inv = db().prepare("SELECT id,email,role,used_at,revoked_at,expires_at FROM invitations WHERE token_hash=?").get(sha256(token)) as
      { id: string; email: string; role: PublicUser["role"]; used_at: string | null; revoked_at: string | null; expires_at: string } | undefined;
    if (!inv || invStatus(inv, now) !== "pending") throw Error("This invitation link is not valid or has expired");
    const id = randomUUID();
    const used = db().prepare("UPDATE invitations SET used_at=?,used_by=? WHERE id=? AND used_at IS NULL AND revoked_at IS NULL").run(now.toISOString(), id, inv.id);
    if (!used.changes) throw Error("This invitation link is not valid or has expired");
    db()
      .prepare("INSERT INTO users(id,email,name,role,password_hash,created_at,created_by) VALUES(?,?,?,?,?,?,?)")
      .run(id, inv.email, name, inv.role, hash, now.toISOString(), "invitation");
    audit({ id, name, role: inv.role }, "invitation.accept", inv.email, `role ${inv.role}`, "", now);
    return pub(db().prepare(`SELECT ${COLS} FROM users WHERE id=?`).get(id) as Row);
  });
}

// ---- management ----------------------------------------------------------------------------------
export function setRole(actor: Actor, id: string, role: string, now = new Date()) {
  if (!(assignable as readonly string[]).includes(role)) throw Error("Role must be sales or viewer");
  const r = db().prepare("UPDATE users SET role=? WHERE id=?").run(role, id);
  if (!r.changes) throw Error("User unavailable");
  // existing sessions keep working but the role is read from the user row on every request
  audit(actor, "user.role", id, `role ${role}`, "", now);
}
export function setDisabled(actor: Actor, id: string, disabled: boolean, now = new Date()) {
  const r = db().prepare("UPDATE users SET disabled=? WHERE id=?").run(disabled ? 1 : 0, id);
  if (!r.changes) throw Error("User unavailable");
  if (disabled) db().prepare("UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL").run(now.toISOString(), id);
  audit(actor, disabled ? "user.disable" : "user.enable", id, "", "", now);
}
export function resetPassword(actor: Actor, id: string, password: string, now = new Date()) {
  const hash = hashPassword(password);
  const r = db().prepare("UPDATE users SET password_hash=? WHERE id=?").run(hash, id);
  if (!r.changes) throw Error("User unavailable");
  db().prepare("UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL").run(now.toISOString(), id);
  audit(actor, "user.password", id, "password reset, sessions ended", "", now);
}

// ---- sign-in -------------------------------------------------------------------------------------
export type Session = { token: string; csrf: string; user: PublicUser; expiresAt: string };
/** Same error and similar cost for an unknown email, a wrong password and a disabled account. */
export function login(email: string, password: string, meta: { ip?: string; ua?: string } = {}, now = new Date()): Session {
  const e = String(email ?? "").trim().toLowerCase().slice(0, 254);
  const row = db().prepare(`SELECT ${COLS},password_hash FROM users WHERE email=?`).get(e) as (Row & { password_hash: string }) | undefined;
  const ok = verifyPassword(String(password ?? ""), row ? row.password_hash : dummyHash());
  if (!row || !ok || row.disabled) {
    audit({ id: row?.id ?? "", name: row?.name ?? "", role: row?.role ?? "" }, "login.fail", e.slice(0, 120), "", meta.ip ?? "", now);
    throw Error("Email or password is not correct");
  }
  const token = newToken(32);
  const csrf = newToken(24);
  const expires = new Date(now.getTime() + SESSION_HOURS * 3_600_000);
  db()
    .prepare("INSERT INTO sessions(id,user_id,csrf_hash,created_at,last_seen_at,expires_at,ip,ua) VALUES(?,?,?,?,?,?,?,?)")
    .run(sha256(token), row.id, sha256(csrf), now.toISOString(), now.toISOString(), expires.toISOString(), (meta.ip ?? "").slice(0, 45), (meta.ua ?? "").slice(0, 160));
  db().prepare("UPDATE users SET last_login_at=? WHERE id=?").run(now.toISOString(), row.id);
  const user = pub(row);
  audit({ id: user.id, name: user.name, role: user.role }, "login", user.email, "", meta.ip ?? "", now);
  return { token, csrf, user, expiresAt: expires.toISOString() };
}
export type SessionInfo = { user: PublicUser; sessionId: string; csrfHash: string };
/** Looks a session up by token. Revoked, expired and disabled-user sessions are rejected; the role is read fresh. */
export function lookupSession(token: string, now = new Date()): SessionInfo | null {
  if (typeof token !== "string" || token.length < 40 || token.length > 100) return null;
  const id = sha256(token);
  const r = db()
    .prepare(
      `SELECT s.csrf_hash,s.expires_at,s.revoked_at,u.id,u.email,u.name,u.role,u.disabled,u.created_at,u.last_login_at
       FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=?`,
    )
    .get(id) as (Row & { csrf_hash: string; expires_at: string; revoked_at: string | null }) | undefined;
  if (!r || r.revoked_at || r.disabled || Date.parse(r.expires_at) <= now.getTime()) return null;
  return { user: pub(r), sessionId: id, csrfHash: r.csrf_hash };
}
export const csrfMatches = (info: SessionInfo, header: string | null) => !!header && header.length < 100 && safeEqual(sha256(header), info.csrfHash);
export function logout(token: string, now = new Date()) {
  const info = lookupSession(token, now);
  if (!info) return;
  db().prepare("UPDATE sessions SET revoked_at=? WHERE id=?").run(now.toISOString(), info.sessionId);
  audit({ id: info.user.id, name: info.user.name, role: info.user.role }, "logout", info.user.email, "", "", now);
}
/** Sessions of the user that are still valid (for the team page). */
export function activeSessions(userId: string, now = new Date()) {
  return (db().prepare("SELECT COUNT(*) n FROM sessions WHERE user_id=? AND revoked_at IS NULL AND expires_at>?").get(userId, now.toISOString()) as { n: number }).n;
}
export function endSessions(actor: Actor, userId: string, now = new Date()) {
  db().prepare("UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL").run(now.toISOString(), userId);
  audit(actor, "user.sessions_ended", userId, "", "", now);
}
