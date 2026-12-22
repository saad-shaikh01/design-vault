import { resolveMx, resolve4 } from "node:dns/promises";
import nodemailer from "nodemailer";
import type { Lead } from "../model";
import type { ChannelAdapter, Message, SendContext } from "./adapter";
import { SendError } from "./send-error";

/**
 * Real email adapters (P4): SMTP through nodemailer and the Resend HTTP API. Both talk to the
 * network only through the injectable dependencies below, so tests use in-process fakes.
 * Credentials come from the server environment and are never stored, logged or returned.
 */

export type SmtpConfig = { host: string; port: number; secure: boolean; user: string; pass: string };
export type SmtpMail = {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
  headers: Record<string, string>;
};
export type SmtpTransport = {
  sendMail(mail: SmtpMail): Promise<{ messageId?: string }>;
};
export type Deps = {
  smtp: (cfg: SmtpConfig) => SmtpTransport;
  fetch: typeof fetch;
  /** MX records of a domain; throws an error with `code` ENOTFOUND/ENODATA when there are none. */
  resolveMx: (domain: string) => Promise<{ exchange: string }[]>;
  /** Fallback when a domain has no MX: an address record means mail is accepted there. */
  resolveA: (domain: string) => Promise<string[]>;
  env: () => NodeJS.ProcessEnv;
};

const defaults: Deps = {
  smtp: (cfg) =>
    nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: { user: cfg.user, pass: cfg.pass },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
    }) as unknown as SmtpTransport,
  fetch: (...a) => fetch(...a),
  resolveMx: (d) => resolveMx(d),
  resolveA: (d) => resolve4(d),
  env: () => process.env,
};
let deps: Deps = defaults;
/** Tests inject fake transports, DNS and environment here. Call with no argument to restore. */
export function setEmailDeps(d?: Partial<Deps>) {
  deps = d ? { ...defaults, ...d } : defaults;
}

export function smtpConfig(env = deps.env()): SmtpConfig | null {
  const host = env.STUDIO_SMTP_HOST?.trim();
  const user = env.STUDIO_SMTP_USER?.trim();
  const pass = env.STUDIO_SMTP_PASS;
  if (!host || !user || !pass) return null;
  const port = Number(env.STUDIO_SMTP_PORT) || 587;
  const secure = env.STUDIO_SMTP_SECURE ? /^(1|true|yes)$/i.test(env.STUDIO_SMTP_SECURE) : port === 465;
  return { host, port, secure, user, pass };
}
export const resendKey = (env = deps.env()) => env.RESEND_API_KEY?.trim() || "";

/** Non-secret summary for the UI: which provider is configured, never any value. */
export function providerConfigured(provider: "smtp" | "resend") {
  return provider === "resend" ? !!resendKey() : !!smtpConfig();
}

/** Strips line breaks and control characters so a field can never add a header. */
export const cleanHeader = (v: string) => v.replace(/[\r\n\u0000-\u001f\u007f]+/g, " ").trim();

const EMAIL = /^[^\s@<>,;"()]+@[^\s@<>,;"()]+\.[a-z]{2,}$/i;
/** Address hygiene before any network call: syntax, length and header safety. */
export function addressProblem(address: string): string | null {
  const a = address.trim();
  if (!a) return "This lead has no email address";
  if (/[\r\n\u0000-\u001f]/.test(a)) return "The email address contains control characters";
  if (a.length > 254) return "The email address is too long";
  if (!EMAIL.test(a)) return "The email address is not valid";
  const [local, domain] = a.split("@");
  if (local.length > 64 || domain.length > 253) return "The email address is too long";
  if (/\.\./.test(a) || /^\.|\.$/.test(local)) return "The email address is not valid";
  return null;
}

/** MX check behind the injectable resolver. DNS timeouts are not treated as a bad address. */
export async function mxProblem(address: string): Promise<{ reason: string; retryable: boolean } | null> {
  const domain = address.split("@")[1].toLowerCase();
  try {
    const mx = await deps.resolveMx(domain);
    if (mx.length) return null;
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code !== "ENOTFOUND" && code !== "ENODATA") return null; // transient DNS trouble
  }
  try {
    if ((await deps.resolveA(domain)).length) return null;
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code !== "ENOTFOUND" && code !== "ENODATA") return null;
  }
  return { reason: `${domain} has no mail server (no MX record)`, retryable: false };
}

const esc = (t: string) =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const link = (t: string) =>
  esc(t).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1">$1</a>');
/** HTML alternative built from the final plain text: body paragraphs, then the muted footer. */
export function htmlFromText(text: string) {
  const [body, ...rest] = text.split("\n\n--\n");
  const paras = (t: string) =>
    t
      .trim()
      .split(/\n{2,}/)
      .map((p) => `<p style="margin:0 0 14px">${link(p).replace(/\n/g, "<br>")}</p>`)
      .join("");
  const footer = rest.length
    ? `<div style="margin-top:22px;padding-top:12px;border-top:1px solid #e5e5e5;color:#6b6b6b;font-size:12px;line-height:1.5">${link(rest.join("\n\n--\n")).replace(/\n/g, "<br>")}</div>`
    : "";
  return `<!doctype html><html><body style="font:15px/1.55 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1c1c1c;max-width:560px">${paras(body)}${footer}</body></html>`;
}

/** Display From: "Sender name <address>" with the name made safe. */
export const fromHeader = (sender: string, fromEmail: string) => {
  const name = cleanHeader(sender).replace(/["\\<>]/g, "");
  return name ? `"${name}" <${fromEmail}>` : fromEmail;
};

const HARD = new Set([550, 551, 553, 554]);
function smtpAdapter(): ChannelAdapter {
  return {
    id: "email-smtp",
    channel: "email",
    validate: validateEmail,
    verify,
    async send(msg, ctx) {
      const cfg = smtpConfig();
      if (!cfg) throw new SendError("SMTP is not configured on the server");
      if (!ctx.from) throw new SendError("No from address");
      try {
        const r = await deps.smtp(cfg).sendMail(mail(ctx));
        return { providerId: String(r.messageId || "smtp-" + msg.id).replace(/[<>]/g, "") };
      } catch (e) {
        const code = (e as { responseCode?: number }).responseCode;
        throw new SendError(safeError(e), !!code && HARD.has(code));
      }
    },
  };
}
function resendAdapter(): ChannelAdapter {
  return {
    id: "email-resend",
    channel: "email",
    validate: validateEmail,
    verify,
    async send(msg, ctx) {
      const key = resendKey();
      if (!key) throw new SendError("Resend is not configured on the server");
      if (!ctx.from) throw new SendError("No from address");
      let res: Response;
      try {
        res = await deps.fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: "Bearer " + key,
            "Content-Type": "application/json",
            "Idempotency-Key": msg.id,
          },
          body: JSON.stringify({
            from: ctx.from,
            to: [ctx.to],
            subject: ctx.subject,
            text: ctx.text,
            html: ctx.html,
            reply_to: ctx.replyTo || undefined,
            headers: ctx.headers,
          }),
          signal: AbortSignal.timeout(20000),
        });
      } catch (e) {
        throw new SendError(safeError(e));
      }
      const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!res.ok || !body.id)
        throw new SendError(`Resend rejected the message (${res.status}) ${String(body.message ?? "").slice(0, 160)}`.trim());
      return { providerId: body.id };
    },
  };
}
const mail = (ctx: SendContext): SmtpMail => ({
  from: ctx.from!,
  to: ctx.to,
  replyTo: ctx.replyTo || undefined,
  subject: ctx.subject,
  text: ctx.text,
  html: ctx.html,
  headers: ctx.headers,
});
/** Error text for logs and the UI: no stack, no credentials even if the server echoed them. */
function safeError(e: unknown) {
  let m = e instanceof Error ? e.message : "Send failed";
  for (const k of [resendKey(), deps.env().STUDIO_SMTP_PASS ?? ""]) if (k.length > 3) m = m.split(k).join("***");
  return m.replace(/[\r\n]+/g, " ").slice(0, 240);
}
function validateEmail(lead: Lead) {
  const p = addressProblem(lead.profile.email);
  return p ? ({ ok: false, reason: p } as const) : ({ ok: true } as const);
}
async function verify(lead: Lead) {
  const m = await mxProblem(lead.profile.email.trim());
  return m ? ({ ok: false, reason: m.reason, retryable: m.retryable } as const) : ({ ok: true } as const);
}

export const realEmailAdapter = (provider: "smtp" | "resend"): ChannelAdapter =>
  provider === "resend" ? resendAdapter() : smtpAdapter();

export type { Message };
