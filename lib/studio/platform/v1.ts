import { db, get } from "../store";
import { clientKey, hit, limits } from "../security/limit";
import { authKey, type KeyAuth, type Scope } from "./apikeys";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
export const apiJson = (data: unknown, status = 200, extra: Record<string, string> = {}) => Response.json(data, { status, headers: { ...headers, ...extra } });

/** Read-only API guard: GET only, Bearer key, scope check, per-key rate limit. Returns the key or a ready response. */
export function guard(r: Request, scope?: Scope): { key: Extract<KeyAuth, { ok: true }> } | { res: Response } {
  if (r.method !== "GET") return { res: apiJson({ error: "This API is read-only" }, 405, { Allow: "GET" }) };
  const a = authKey(r, scope);
  if (!a.ok) return { res: apiJson({ error: a.error }, a.status, a.status === 401 ? { "WWW-Authenticate": 'Bearer realm="studio"' } : {}) };
  const lim = limits().api;
  const v = hit(`api:${a.id}:${clientKey(r)}`, lim.max, lim.windowMs);
  if (!v.ok) return { res: apiJson({ error: "Too many requests" }, 429, { "Retry-After": String(v.retryAfter) }) };
  return { key: a };
}

type Row = Record<string, string | number | null>;
/** Public shape of a lead. No pitch token, no notes, no files, no audit text; contacts only with the leads:contacts scope. */
export function leadView(row: Row, contacts: boolean) {
  return {
    id: row.id,
    name: row.name,
    industry: row.industry,
    city: row.city,
    stage: row.stage,
    state: row.state,
    score: row.score,
    source: row.source,
    tags: String(row.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean),
    suppressed: !!row.suppressed,
    createdAt: row.created,
    updatedAt: row.updated_at,
    ...(contacts ? { email: row.email, phone: row.phone } : {}),
  };
}
const COLS = "id,name,industry,city,stage,state,score,source,tags,suppressed,created,updated_at,email,phone";
export function listLeads(q: URLSearchParams, contacts: boolean) {
  const limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 25));
  const where: string[] = [];
  const args: (string | number)[] = [];
  const stage = q.get("stage");
  if (stage) {
    where.push("stage=?");
    args.push(stage);
  }
  const since = q.get("updated_since");
  if (since && !Number.isNaN(Date.parse(since))) {
    where.push("updated_at>?");
    args.push(new Date(since).toISOString());
  }
  // keyset pagination on (updated_at, id): stable while leads change
  const cur = q.get("cursor");
  if (cur) {
    const [t, id] = Buffer.from(cur, "base64url").toString().split("|");
    if (t !== undefined && id) {
      where.push("(updated_at>? OR (updated_at=? AND id>?))");
      args.push(t, t, id);
    }
  }
  const rows = db().prepare(`SELECT ${COLS} FROM leads_index ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY updated_at,id LIMIT ?`).all(...args, limit + 1) as Row[];
  const more = rows.length > limit;
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    data: page.map((r) => leadView(r, contacts)),
    nextCursor: more && last ? Buffer.from(`${last.updated_at}|${last.id}`).toString("base64url") : null,
  };
}
export function oneLead(id: string, contacts: boolean) {
  try {
    get(id);
  } catch {
    return null;
  }
  const row = db().prepare(`SELECT ${COLS} FROM leads_index WHERE id=?`).get(id) as Row | undefined;
  return row ? leadView(row, contacts) : null;
}
/** Message metadata only: channel, kind, status and times. Never subject, body or recipient. */
export function listMessages(q: URLSearchParams) {
  const limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 25));
  const where: string[] = [];
  const args: (string | number)[] = [];
  for (const [param, col] of [["lead", "lead_id"], ["status", "status"], ["channel", "channel"]] as const) {
    const v = q.get(param);
    if (v) {
      where.push(`${col}=?`);
      args.push(v);
    }
  }
  const before = Number(q.get("cursor")) || 0;
  if (before) {
    where.push("rowid<?");
    args.push(before);
  }
  const rows = db().prepare(`SELECT rowid rid,id,lead_id,channel,kind,status,scheduled_at,sent_at,created_at FROM messages ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY rowid DESC LIMIT ?`).all(...args, limit + 1) as Row[];
  const page = rows.slice(0, limit);
  return {
    data: page.map((m) => ({ id: m.id, leadId: m.lead_id, channel: m.channel, kind: m.kind, status: m.status, scheduledAt: m.scheduled_at, sentAt: m.sent_at, createdAt: m.created_at })),
    nextCursor: rows.length > limit ? String(page[page.length - 1].rid) : null,
  };
}
