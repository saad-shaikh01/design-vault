import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "../store";
import { logSend } from "../messaging/log";
import { addressOf, cleanLine } from "./clean";
import { applyDelivery, type DeliveryState } from "./delivery";
import { ingestInbound } from "./intake";

/**
 * Provider webhooks: Resend (delivery, bounce, complaint, inbound) and WhatsApp Cloud (statuses, inbound).
 * Every request is authenticated by its signature, computed over the raw body with a secret from the server
 * environment. A missing secret means the endpoint is off; an unsigned or wrongly signed request is rejected
 * before the body is parsed. Events carry unique ids, so a retried delivery is applied once.
 */
export type HookResult = { status: number; body: Record<string, unknown>; text?: string };
type Env = Record<string, string | undefined>;

export const MAX_HOOK_BYTES = 1_000_000;
const TOLERANCE_SEC = 300;
const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Names of the webhook variables that are set (never their values), for the settings screen. */
export const hookStatus = (env: Env = process.env) => ({
  resend: !!env.RESEND_WEBHOOK_SECRET?.trim(),
  whatsapp: !!env.WHATSAPP_APP_SECRET?.trim(),
  whatsappVerify: !!env.WHATSAPP_VERIFY_TOKEN?.trim(),
});

/** Svix scheme used by Resend: HMAC-SHA256 over "id.timestamp.body" with the base64 key after "whsec_". */
export function verifySvix(opts: { secret: string; id: string; timestamp: string; signature: string; body: string; now?: Date }) {
  const ts = Number(opts.timestamp);
  const now = (opts.now ?? new Date()).getTime() / 1000;
  if (!opts.id || !Number.isFinite(ts) || Math.abs(now - ts) > TOLERANCE_SEC) return false;
  const key = Buffer.from(opts.secret.replace(/^whsec_/, ""), "base64");
  if (!key.length) return false;
  const expected = createHmac("sha256", key).update(`${opts.id}.${opts.timestamp}.${opts.body}`).digest("base64");
  return opts.signature
    .split(" ")
    .map((p) => p.trim())
    .filter(Boolean)
    .some((p) => {
      const [v, sig] = p.split(",");
      return v === "v1" && !!sig && safeEqual(sig, expected);
    });
}
/** Signs a payload the way Resend does. Used by tests and fixtures only. */
export const signSvix = (secret: string, id: string, timestamp: string, body: string) =>
  "v1," + createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64");

/** Meta scheme: "sha256=<hex HMAC-SHA256 of the raw body with the app secret>". */
export function verifyMeta(opts: { secret: string; header: string; body: string }) {
  const m = /^sha256=([0-9a-f]{64})$/i.exec(opts.header.trim());
  if (!m) return false;
  const expected = createHmac("sha256", opts.secret).update(opts.body).digest("hex");
  return safeEqual(m[1].toLowerCase(), expected);
}
export const signMeta = (secret: string, body: string) => "sha256=" + createHmac("sha256", secret).update(body).digest("hex");

let recorded: string[] = [];
/** Records an event id. Returns false when it was already handled (a provider retry). */
function firstTime(id: string, source: string, type: string, now: Date) {
  const key = `${source}:${id}`.slice(0, 300);
  const fresh = !!db().prepare("INSERT OR IGNORE INTO webhook_events(id,source,type,ts) VALUES(?,?,?,?)").run(key, source, type.slice(0, 80), now.toISOString()).changes;
  if (fresh) recorded.push(key);
  return fresh;
}
/** Runs a handler; when it throws, the event ids it recorded are forgotten so the provider's retry is processed. */
function guarded(fn: () => HookResult): HookResult {
  recorded = [];
  try {
    return fn();
  } catch {
    for (const k of recorded) db().prepare("DELETE FROM webhook_events WHERE id=?").run(k);
    return { status: 500, body: { error: "Could not process the event" } };
  }
}
const json = (v: string): Record<string, unknown> | null => {
  try {
    const o = JSON.parse(v);
    return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};
const str = (v: unknown, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");
const rec = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const RESEND_STATES: Record<string, DeliveryState> = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.delivery_delayed": "delayed",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.failed": "failed",
};

/** POST /api/studio/webhooks/resend */
export const handleResend = (rawBody: string, headers: { get(name: string): string | null }, env: Env = process.env, now = new Date()): HookResult =>
  guarded(() => resend(rawBody, headers, env, now));
function resend(rawBody: string, headers: { get(name: string): string | null }, env: Env, now: Date): HookResult {
  const secret = env.RESEND_WEBHOOK_SECRET?.trim();
  if (!secret) return { status: 503, body: { error: "Resend webhook is not configured" } };
  if (rawBody.length > MAX_HOOK_BYTES) return { status: 413, body: { error: "Too large" } };
  const id = headers.get("svix-id") ?? "";
  if (!verifySvix({ secret, id, timestamp: headers.get("svix-timestamp") ?? "", signature: headers.get("svix-signature") ?? "", body: rawBody, now }))
    return { status: 401, body: { error: "Invalid signature" } };
  const ev = json(rawBody);
  if (!ev) return { status: 400, body: { error: "Invalid JSON" } };
  const type = str(ev.type, 60);
  const data = rec(ev.data);
  if (!firstTime(id, "resend", type, now)) return { status: 200, body: { ok: true, duplicate: true } };

  if (type === "email.received") {
    const from = addressOf(str(data.from, 300));
    const hdr = rec(data.headers);
    const res = ingestInbound(
      {
        channel: "email",
        source: "resend",
        from,
        subject: str(data.subject, 300),
        text: str(data.text, 40000),
        html: str(data.html, 80000),
        externalId: str(data.message_id, 300).replace(/^[<\s]+|[>\s]+$/g, "") || str(data.email_id, 100) || id,
        inReplyTo: str(hdr["in-reply-to"] ?? hdr["In-Reply-To"], 300),
        references: str(hdr.references ?? hdr.References, 2000).split(/\s+/).filter(Boolean),
        receivedAt: ev.created_at ? new Date(str(ev.created_at, 40)) : now,
        autoReply: /auto/i.test(str(hdr["auto-submitted"] ?? hdr["Auto-Submitted"], 40)) && !/^no$/i.test(str(hdr["auto-submitted"] ?? hdr["Auto-Submitted"], 40)),
      },
      now,
    );
    return { status: 200, body: { ok: true, result: res.status } };
  }
  const state = RESEND_STATES[type];
  if (!state) return { status: 200, body: { ok: true, ignored: type } };
  const bounce = rec(data.bounce);
  const permanent = !/^transient|undetermined/i.test(str(bounce.type, 30)) || state !== "bounced";
  const r = applyDelivery(
    {
      providerId: str(data.email_id, 200),
      state,
      at: ev.created_at ? new Date(str(ev.created_at, 40)) : now,
      detail: [str(bounce.type, 30), str(bounce.subType, 40), str(bounce.message, 200), str(data.reason, 200)].filter(Boolean).join(" · "),
      bounce: state === "bounced" ? (permanent ? "hard" : "soft") : undefined,
    },
    now,
  );
  return { status: 200, body: { ok: true, matched: r.matched } };
}

/** GET /api/studio/webhooks/whatsapp: Meta's one-time subscription handshake. */
export function verifyWhatsAppSubscription(q: URLSearchParams, env: Env = process.env): HookResult {
  const token = env.WHATSAPP_VERIFY_TOKEN?.trim();
  if (!token) return { status: 503, body: { error: "WhatsApp webhook is not configured" } };
  const given = q.get("hub.verify_token") ?? "";
  if (q.get("hub.mode") === "subscribe" && given && safeEqual(given, token))
    return { status: 200, body: {}, text: cleanLine(q.get("hub.challenge") ?? "", 200) };
  return { status: 403, body: { error: "Verification failed" } };
}

const WA_STATES: Record<string, DeliveryState> = { sent: "sent", delivered: "delivered", read: "read", failed: "failed" };

/** POST /api/studio/webhooks/whatsapp */
export const handleWhatsApp = (rawBody: string, headers: { get(name: string): string | null }, env: Env = process.env, now = new Date()): HookResult =>
  guarded(() => whatsapp(rawBody, headers, env, now));
function whatsapp(rawBody: string, headers: { get(name: string): string | null }, env: Env, now: Date): HookResult {
  const secret = env.WHATSAPP_APP_SECRET?.trim();
  if (!secret) return { status: 503, body: { error: "WhatsApp webhook is not configured" } };
  if (rawBody.length > MAX_HOOK_BYTES) return { status: 413, body: { error: "Too large" } };
  if (!verifyMeta({ secret, header: headers.get("x-hub-signature-256") ?? "", body: rawBody }))
    return { status: 401, body: { error: "Invalid signature" } };
  const ev = json(rawBody);
  if (!ev) return { status: 400, body: { error: "Invalid JSON" } };
  let stored = 0;
  let statuses = 0;
  const entries = Array.isArray(ev.entry) ? ev.entry : [];
  for (const entry of entries.slice(0, 50))
    for (const change of (Array.isArray(rec(entry).changes) ? (rec(entry).changes as unknown[]) : []).slice(0, 50)) {
      const value = rec(rec(change).value);
      for (const s of (Array.isArray(value.statuses) ? (value.statuses as unknown[]) : []).slice(0, 200)) {
        const o = rec(s);
        const state = WA_STATES[str(o.status, 20)];
        const wamid = str(o.id, 200);
        if (!state || !wamid || !firstTime(`${wamid}:${state}`, "whatsapp", "status", now)) continue;
        const err = rec((Array.isArray(o.errors) ? o.errors : [])[0]);
        applyDelivery(
          {
            providerId: wamid,
            state,
            at: o.timestamp ? new Date(Number(o.timestamp) * 1000) : now,
            detail: [str(err.code, 20), str(err.title, 160), str(err.message, 160)].filter(Boolean).join(" · "),
          },
          now,
        );
        statuses++;
      }
      for (const m of (Array.isArray(value.messages) ? (value.messages as unknown[]) : []).slice(0, 200)) {
        const o = rec(m);
        const wamid = str(o.id, 200);
        if (!wamid || !firstTime(`${wamid}:in`, "whatsapp", "message", now)) continue;
        const type = str(o.type, 30);
        const text =
          type === "text"
            ? str(rec(o.text).body, 20000)
            : type === "button"
              ? str(rec(o.button).text, 500)
              : type === "interactive"
                ? str(rec(rec(o.interactive).button_reply).title, 500) || str(rec(rec(o.interactive).list_reply).title, 500)
                : `[${type || "message"} received. Open WhatsApp to view it.]`;
        const res = ingestInbound(
          {
            channel: "whatsapp",
            source: "whatsapp",
            from: str(o.from, 40),
            text,
            externalId: wamid,
            inReplyTo: str(rec(o.context).id, 200),
            receivedAt: o.timestamp ? new Date(Number(o.timestamp) * 1000) : now,
          },
          now,
        );
        if (res.status === "stored") stored++;
      }
    }
  if (stored || statuses) logSend("webhook", `whatsapp · ${stored} messages · ${statuses} statuses`, { channel: "whatsapp" }, now);
  return { status: 200, body: { ok: true, messages: stored, statuses } };
}
