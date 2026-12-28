import { db } from "../store";
import { redact } from "../security/redact";
import type { Role } from "./roles";

export type Actor = { id: string; name: string; role: Role | "" };
export const system: Actor = { id: "system", name: "System", role: "" };

/** Append-only (triggers refuse update and delete). Details are redacted and capped; never pass secrets. */
export function audit(actor: Actor, action: string, target = "", detail = "", ip = "", now = new Date()) {
  try {
    db()
      .prepare("INSERT INTO audit_log(ts,actor_id,actor_name,role,action,target,detail,ip) VALUES(?,?,?,?,?,?,?,?)")
      .run(now.toISOString(), actor.id, actor.name.slice(0, 80), actor.role, action.slice(0, 60), target.slice(0, 120), redact(detail).slice(0, 300), ip.slice(0, 45));
  } catch {
    /* an audit failure must never take a request down, and must never leak */
  }
}
export type AuditRow = { id: number; ts: string; actor_id: string; actor_name: string; role: string; action: string; target: string; detail: string };
export function listAudit(opts: { actor?: string; limit?: number; before?: number } = {}): AuditRow[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.actor) {
    where.push("actor_id=?");
    args.push(opts.actor);
  }
  if (opts.before) {
    where.push("id<?");
    args.push(opts.before);
  }
  return db()
    .prepare(`SELECT id,ts,actor_id,actor_name,role,action,target,detail FROM audit_log ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT ?`)
    .all(...args, Math.min(200, opts.limit ?? 100)) as AuditRow[];
}
