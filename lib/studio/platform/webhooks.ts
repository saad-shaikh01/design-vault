import { createHmac, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";
import type { DatabaseSync } from "node:sqlite";
import { db } from "../store";
import { audit, type Actor } from "../team/audit";
import { safeEqual, sha256 } from "../team/crypto";
import { redact } from "../security/redact";

export const EVENTS = ["lead.created", "lead.stage_changed", "reply.received", "lead.won"] as const;
export type EventType = (typeof EVENTS)[number];
export const eventHelp: Record<EventType, string> = {
  "lead.created": "A lead was added",
  "lead.stage_changed": "A lead moved to another stage",
  "reply.received": "A reply arrived (email or WhatsApp). Never includes the message text",
  "lead.won": "A lead reached the Won stage",
};
/** Seconds to wait before attempt 2, 3, 4, 5 (the first attempt is immediate). After the last one the delivery is marked dead. */
export const RETRY_SECONDS = [60, 300, 1800, 7200, 43200];
export const MAX_ATTEMPTS = RETRY_SECONDS.length + 1;

// ---- signing --------------------------------------------------------------------------------------
/**
 * The signing secret is derived (HMAC) from a server key and the endpoint id and version, so it is never
 * stored: the owner sees it once at creation or rotation, and the database holds only a fingerprint hash.
 * The server key is STUDIO_SECRET_KEY, or STUDIO_PASSWORD when that is not set (changing it changes every secret).
 */
function masterKey() {
  const k = process.env.STUDIO_SECRET_KEY || process.env.STUDIO_PASSWORD;
  if (!k || k.length < 16) throw Error("Set STUDIO_SECRET_KEY or STUDIO_PASSWORD (16+ characters) before using webhooks");
  return k;
}
export const secretFor = (id: string, version: number) => "whsec_" + createHmac("sha256", masterKey()).update(`webhook:${id}:${version}`).digest("base64url");
export const sign = (secret: string, body: string, t: number) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
/** Receiver-side check (documented for n8n/Zapier code steps, used in tests): constant time, 5 minute tolerance. */
export function verifySignature(secret: string, header: string, body: string, nowSec = Math.floor(Date.now() / 1000), tolerance = 300) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=") as [string, string]));
  const t = Number(parts.t);
  if (!parts.v1 || !Number.isFinite(t) || Math.abs(nowSec - t) > tolerance) return false;
  return safeEqual(parts.v1, sign(secret, body, t).split("v1=")[1]);
}

// ---- destination safety ---------------------------------------------------------------------------
const allowPrivate = () => process.env.STUDIO_WEBHOOK_ALLOW_PRIVATE === "1";
const isPublicIp = (ip: string) => {
  try {
    const a = ipaddr.parse(ip);
    const r = (a.kind() === "ipv6" && (a as ipaddr.IPv6).isIPv4MappedAddress() ? (a as ipaddr.IPv6).toIPv4Address() : a).range();
    return r === "unicast";
  } catch {
    return false;
  }
};
/** Syntax and literal-address checks (no DNS). https only, unless the owner opted into private/http targets for a self-hosted n8n. */
export function checkUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(String(raw).trim());
  } catch {
    throw Error("Enter a full URL, for example https://n8n.example.com/webhook/studio");
  }
  if (u.username || u.password) throw Error("Do not put credentials in the URL");
  if (u.protocol !== "https:" && !(allowPrivate() && u.protocol === "http:")) throw Error("The URL must start with https://");
  if (!allowPrivate()) {
    const h = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) throw Error("That address is private. Use a public https URL.");
    if (ipaddr.isValid(h) && !isPublicIp(h)) throw Error("That address is private. Use a public https URL.");
  }
  return u;
}
/** Delivery-time check: every address the name resolves to must be public. */
export async function assertPublicHost(u: URL, resolve: (h: string) => Promise<string[]> = async (h) => (await lookup(h, { all: true })).map((a) => a.address)) {
  if (allowPrivate()) return;
  const h = u.hostname.replace(/^\[|\]$/g, "");
  const addrs = ipaddr.isValid(h) ? [h] : await resolve(h);
  if (!addrs.length || !addrs.every(isPublicIp)) throw Error("Destination resolves to a private address");
}

// ---- endpoints ------------------------------------------------------------------------------------
export type EndpointView = { id: string; url: string; events: EventType[]; active: boolean; secretHint: string; disabledReason: string; createdAt: string; pending: number; failed: number };
type ERow = { id: string; url: string; events: string; active: number; secret_version: number; secret_hash: string; created_at: string; disabled_reason: string };
const cleanEvents = (e: unknown): EventType[] => {
  const list = [...new Set(Array.isArray(e) ? e.map(String) : [])].filter((x): x is EventType => (EVENTS as readonly string[]).includes(x));
  if (!list.length) throw Error("Choose at least one event");
  return list;
};
export function createEndpoint(actor: Actor, input: { url: string; events: unknown }, now = new Date()) {
  const u = checkUrl(input.url);
  const events = cleanEvents(input.events);
  const id = randomUUID();
  const secret = secretFor(id, 1);
  db()
    .prepare("INSERT INTO webhook_endpoints(id,url,events,secret_version,secret_hash,created_by,created_at) VALUES(?,?,?,?,?,?,?)")
    .run(id, u.toString(), JSON.stringify(events), 1, sha256(secret), actor.id, now.toISOString());
  audit(actor, "webhook.create", id, `${u.origin} · ${events.join(" ")}`, "", now);
  return { id, secret };
}
export function rotateSecret(actor: Actor, id: string, now = new Date()) {
  const r = db().prepare("SELECT secret_version v FROM webhook_endpoints WHERE id=?").get(id) as { v: number } | undefined;
  if (!r) throw Error("Webhook unavailable");
  const secret = secretFor(id, r.v + 1);
  db().prepare("UPDATE webhook_endpoints SET secret_version=?,secret_hash=? WHERE id=?").run(r.v + 1, sha256(secret), id);
  audit(actor, "webhook.rotate", id, "", "", now);
  return { id, secret };
}
export function updateEndpoint(actor: Actor, id: string, patch: { url?: string; events?: unknown; active?: boolean }, now = new Date()) {
  const cur = db().prepare("SELECT id FROM webhook_endpoints WHERE id=?").get(id);
  if (!cur) throw Error("Webhook unavailable");
  if (patch.url !== undefined) db().prepare("UPDATE webhook_endpoints SET url=? WHERE id=?").run(checkUrl(patch.url).toString(), id);
  if (patch.events !== undefined) db().prepare("UPDATE webhook_endpoints SET events=? WHERE id=?").run(JSON.stringify(cleanEvents(patch.events)), id);
  if (patch.active !== undefined) db().prepare("UPDATE webhook_endpoints SET active=?,disabled_reason='' WHERE id=?").run(patch.active ? 1 : 0, id);
  audit(actor, "webhook.update", id, "", "", now);
}
export function deleteEndpoint(actor: Actor, id: string, now = new Date()) {
  const r = db().prepare("DELETE FROM webhook_endpoints WHERE id=?").run(id);
  if (!r.changes) throw Error("Webhook unavailable");
  db().prepare("DELETE FROM webhook_deliveries WHERE endpoint_id=?").run(id);
  audit(actor, "webhook.delete", id, "", "", now);
}
export function listEndpoints(): EndpointView[] {
  const rows = db().prepare("SELECT id,url,events,active,secret_version,secret_hash,created_at,disabled_reason FROM webhook_endpoints ORDER BY created_at").all() as ERow[];
  const count = db().prepare("SELECT SUM(status='pending') p,SUM(status='dead') f FROM webhook_deliveries WHERE endpoint_id=?");
  return rows.map((r) => {
    const c = count.get(r.id) as { p: number | null; f: number | null };
    return { id: r.id, url: r.url, events: JSON.parse(r.events), active: !!r.active, secretHint: `whsec_…${r.secret_hash.slice(0, 6)} (v${r.secret_version})`, disabledReason: r.disabled_reason, createdAt: r.created_at, pending: c.p ?? 0, failed: c.f ?? 0 };
  });
}
export type DeliveryView = { id: string; endpointId: string; type: string; status: string; attempts: number; lastStatus: number | null; lastError: string; createdAt: string; nextAttemptAt: string; deliveredAt: string | null };
export function listDeliveries(limit = 50): DeliveryView[] {
  return (db().prepare("SELECT id,endpoint_id,type,status,attempts,last_status,last_error,created_at,next_attempt_at,delivered_at FROM webhook_deliveries ORDER BY created_at DESC,rowid DESC LIMIT ?").all(Math.min(200, limit)) as Record<string, string | number | null>[]).map((r) => ({
    id: r.id as string, endpointId: r.endpoint_id as string, type: r.type as string, status: r.status as string, attempts: r.attempts as number, lastStatus: r.last_status as number | null,
    lastError: r.last_error as string, createdAt: r.created_at as string, nextAttemptAt: r.next_attempt_at as string, deliveredAt: r.delivered_at as string | null,
  }));
}
export function retryDelivery(actor: Actor, id: string, now = new Date()) {
  const r = db().prepare("UPDATE webhook_deliveries SET status='pending',attempts=0,next_attempt_at=?,last_error='' WHERE id=? AND status IN ('dead','failed')").run(now.toISOString(), id);
  if (!r.changes) throw Error("Only failed deliveries can be retried");
  audit(actor, "webhook.retry", id, "", "", now);
}

// ---- events ---------------------------------------------------------------------------------------
/**
 * Queues one delivery per active endpoint subscribed to the event. Called inside the transaction that caused the
 * event, so a rolled-back change never emits. Payloads carry ids, names and stages, never contact details or text.
 */
export function emit(d: DatabaseSync, type: EventType, data: Record<string, unknown>, now = new Date()) {
  try {
    const eps = d.prepare("SELECT id,events FROM webhook_endpoints WHERE active=1").all() as { id: string; events: string }[];
    const mine = eps.filter((e) => (JSON.parse(e.events) as string[]).includes(type));
    if (!mine.length) return 0;
    const eventId = randomUUID();
    const payload = JSON.stringify({ id: eventId, type, created: now.toISOString(), data });
    const ins = d.prepare("INSERT INTO webhook_deliveries(id,endpoint_id,event_id,type,payload,next_attempt_at,created_at) VALUES(?,?,?,?,?,?,?)");
    for (const e of mine) ins.run(randomUUID(), e.id, eventId, type, payload, now.toISOString(), now.toISOString());
    kick();
    return mine.length;
  } catch {
    return 0; // an integration problem must never block saving a lead
  }
}
/** Lead save hook: created / stage changed / won. `before` is the stage in the index before this save (undefined for a new lead). */
export function leadSaved(d: DatabaseSync, l: { id: string; stage: string; profile: { name: string; industry?: string; city?: string }; created?: string }, before: string | undefined, now = new Date()) {
  const base = { leadId: l.id, name: l.profile.name, industry: l.profile.industry ?? "", city: l.profile.city ?? "" };
  if (before === undefined) emit(d, "lead.created", { ...base, stage: l.stage }, now);
  else if (before !== l.stage) {
    emit(d, "lead.stage_changed", { ...base, from: before, to: l.stage }, now);
    if (l.stage === "Won") emit(d, "lead.won", { ...base }, now);
  }
}

// ---- delivery -------------------------------------------------------------------------------------
export type Transport = (req: { url: string; headers: Record<string, string>; body: string }) => Promise<{ status: number }>;
export const fetchTransport: Transport = async ({ url, headers, body }) => {
  const u = checkUrl(url);
  await assertPublicHost(u);
  const res = await fetch(u, { method: "POST", headers, body, redirect: "error", signal: AbortSignal.timeout(8000) });
  await res.body?.cancel();
  return { status: res.status };
};
export type RunResult = { sent: number; failed: number; retried: number };
/** Sends everything that is due. Retries with growing delays; the same event id is sent on every retry so receivers can deduplicate. */
export async function processDeliveries(opts: { now?: Date; transport?: Transport; limit?: number } = {}): Promise<RunResult> {
  const now = opts.now ?? new Date();
  const transport = opts.transport ?? fetchTransport;
  const out: RunResult = { sent: 0, failed: 0, retried: 0 };
  const due = db()
    .prepare("SELECT d.id,d.event_id,d.type,d.payload,d.attempts,e.url,e.active,e.secret_version,e.id eid FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id=d.endpoint_id WHERE d.status='pending' AND d.next_attempt_at<=? ORDER BY d.next_attempt_at LIMIT ?")
    .all(now.toISOString(), opts.limit ?? 20) as { id: string; event_id: string; type: string; payload: string; attempts: number; url: string; active: number; secret_version: number; eid: string }[];
  for (const x of due) {
    // claim: only one runner may send a given attempt
    const claim = db().prepare("UPDATE webhook_deliveries SET attempts=attempts+1,next_attempt_at=? WHERE id=? AND status='pending' AND attempts=?").run(new Date(now.getTime() + 120_000).toISOString(), x.id, x.attempts);
    if (!claim.changes) continue;
    const attempts = x.attempts + 1;
    let status = 0;
    let error = "";
    try {
      if (!x.active) throw Error("Endpoint is switched off");
      const t = Math.floor(now.getTime() / 1000);
      const res = await transport({
        url: x.url,
        body: x.payload,
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "DesignVault-Studio-Webhook/1",
          "X-Studio-Event": x.type,
          "X-Studio-Delivery": x.event_id,
          "X-Studio-Attempt": String(attempts),
          "X-Studio-Signature": sign(secretFor(x.eid, x.secret_version), x.payload, t),
        },
      });
      status = res.status;
      if (status < 200 || status >= 300) error = `HTTP ${status}`;
    } catch (e) {
      error = redact(e).slice(0, 200);
    }
    if (!error) {
      db().prepare("UPDATE webhook_deliveries SET status='success',last_status=?,last_error='',delivered_at=? WHERE id=?").run(status, now.toISOString(), x.id);
      out.sent++;
    } else if (attempts >= MAX_ATTEMPTS || !x.active) {
      db().prepare("UPDATE webhook_deliveries SET status='dead',last_status=?,last_error=? WHERE id=?").run(status || null, error, x.id);
      out.failed++;
    } else {
      const wait = RETRY_SECONDS[attempts - 1];
      db().prepare("UPDATE webhook_deliveries SET last_status=?,last_error=?,next_attempt_at=? WHERE id=?").run(status || null, error, new Date(now.getTime() + wait * 1000).toISOString(), x.id);
      out.retried++;
    }
  }
  return out;
}
let kicking = false;
/** Best-effort immediate delivery after a commit. The worker (or "Send pending now") still retries anything that fails. */
function kick() {
  if (kicking || process.env.VITEST || process.env.STUDIO_WEBHOOK_INLINE === "0") return;
  kicking = true;
  setTimeout(() => {
    kicking = false;
    processDeliveries().catch(() => {});
  }, 200).unref?.();
}
/** A signed test event so the owner can check n8n/Zapier wiring without touching real leads. */
export function sendTest(d: DatabaseSync, id: string, now = new Date()) {
  const e = d.prepare("SELECT id FROM webhook_endpoints WHERE id=?").get(id);
  if (!e) throw Error("Webhook unavailable");
  const eventId = randomUUID();
  d.prepare("INSERT INTO webhook_deliveries(id,endpoint_id,event_id,type,payload,next_attempt_at,created_at) VALUES(?,?,?,?,?,?,?)").run(
    randomUUID(), id, eventId, "test", JSON.stringify({ id: eventId, type: "test", created: now.toISOString(), data: { message: "Test event from Client Studio" } }), now.toISOString(), now.toISOString());
  kick();
}
