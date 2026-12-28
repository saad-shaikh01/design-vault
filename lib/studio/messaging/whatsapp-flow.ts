import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, get, save, transaction } from "../store";
import { log, type Lead } from "../model";
import type { Message } from "./adapter";
import { adapterFor } from "./adapter";
import type { CloudContent } from "./whatsapp-cloud";
import { cloudConfig, COUNTRIES, normalisePhone, waLink, type WaLink } from "./whatsapp";
import { getSettings, missingSettings, whatsappEffective, type MessagingSettings } from "./settings";
import { getMessage, renderContext, type Ctx } from "./messages";
import { leadValues, type Variable } from "./vars";
import { activity, logSend } from "./log";
import { recordSent } from "./record";

/** WhatsApp lets a business send free text only within 24 hours of the customer's last message. */
export const SERVICE_WINDOW_MS = 24 * 3600 * 1000;

/** The person wrote to us on WhatsApp first (an inbound reply is on file). */
export function repliedFirst(leadId: string) {
  return !!db()
    .prepare("SELECT 1 FROM messages WHERE lead_id=? AND channel='whatsapp' AND kind='reply' LIMIT 1")
    .get(leadId);
}
/** Consent for WhatsApp Cloud messages: opted in by the owner's record, or the person wrote first. */
export const hasOptIn = (l: Lead) => !!l.optIn || repliedFirst(l.id);
export function serviceWindowOpen(leadId: string, now: Date) {
  const r = db()
    .prepare("SELECT created_at FROM messages WHERE lead_id=? AND channel='whatsapp' AND kind='reply' ORDER BY created_at DESC LIMIT 1")
    .get(leadId) as { created_at: string } | undefined;
  return !!r && now.getTime() - Date.parse(r.created_at) < SERVICE_WINDOW_MS;
}

export type CloudGate =
  | { ok: true; content: CloudContent }
  | { ok: false; code: "opt_in_required" | "template_missing"; reason: string };

/**
 * Cloud-API-only rules, run after the common guards. The person must have opted in (or written
 * first). First messages and follow-ups are sent as the approved template mapped in settings;
 * free text is only allowed inside the 24-hour window after the person's last message.
 */
export function cloudGate(m: Message, l: Lead, c: Ctx, s: MessagingSettings = getSettings()): CloudGate {
  if (!hasOptIn(l))
    return {
      ok: false,
      code: "opt_in_required",
      reason: `${l.profile.name} has not opted in to WhatsApp messages. Record their consent on the lead first, or use assisted mode.`,
    };
  const now = c.now ?? new Date();
  if (m.kind === "first" || m.kind === "followup") {
    const t = s.whatsappTemplates[m.kind];
    if (!t.name)
      return {
        ok: false,
        code: "template_missing",
        reason: `No approved WhatsApp template is mapped for ${m.kind === "first" ? "first messages" : "follow-ups"}. Add one in Settings.`,
      };
    let params: string[];
    try {
      const values = leadValues(l, t.params, renderContext(c));
      params = t.params.map((p) => (values[p as Variable] ?? "").replace(/\s+/g, " ").trim());
    } catch (e) {
      return { ok: false, code: "template_missing", reason: e instanceof Error ? e.message : "Template values unavailable" };
    }
    if (params.some((p) => !p))
      return { ok: false, code: "template_missing", reason: "A template parameter has no value for this lead" };
    return { ok: true, content: { kind: "template", name: t.name, language: t.language, params } };
  }
  if (!serviceWindowOpen(l.id, now))
    return {
      ok: false,
      code: "template_missing",
      reason: "Free-text WhatsApp messages are only allowed within 24 hours of the customer's last message. Use a template message instead.",
    };
  return { ok: true, content: { kind: "text", body: m.body } };
}

export type AssistedLink = WaLink & { to: string };
/** wa.me link for an approved message in assisted mode, after dispatch() has run every guard. */
export function assistedLink(m: Message, l: Lead, s = getSettings()): AssistedLink {
  const p = normalisePhone(l.profile.phone, s.defaultCountry);
  if (!p.ok) throw Error(p.reason);
  return { ...waLink(p.e164, m.body), to: p.e164 };
}

/**
 * The owner pressed Send in WhatsApp and now confirms. Records the send exactly like an adapter
 * send (message sent, send_log, timeline, stage, caps). Only valid in assisted mode and only for
 * an approved or scheduled message, so a cancelled or suppressed message can never be marked sent.
 */
export function confirmSent(id: string, c: Ctx) {
  const now = c.now ?? new Date();
  const m = getMessage(id);
  if (m.channel !== "whatsapp") throw Error("Only WhatsApp messages are confirmed by hand");
  if (adapterFor("whatsapp").id !== "whatsapp-assisted")
    throw Error("Assisted WhatsApp mode is not active, so there is nothing to confirm");
  if (!["approved", "scheduled"].includes(m.status))
    throw Error(`A ${m.status} message cannot be marked as sent`);
  const l = get(m.lead_id);
  const p = normalisePhone(l.profile.phone, getSettings().defaultCountry);
  const claim = db()
    .prepare("UPDATE messages SET status='sending',provider='whatsapp-assisted' WHERE id=? AND status IN ('approved','scheduled')")
    .run(id);
  if (!claim.changes) throw Error("Already recorded");
  recordSent(m, l, "whatsapp-assisted", "assisted-" + randomUUID().slice(0, 8), p.ok ? p.digits : null, now);
  return getMessage(id);
}

/** Records or withdraws the person's consent to WhatsApp messages. Withdrawing cancels queued WhatsApp messages. */
export function setOptIn(leadId: unknown, optIn: unknown, note: unknown = "", now = new Date()) {
  const id = z.uuid().parse(leadId);
  const on = z.boolean().parse(optIn);
  const text = z.string().max(200).default("").parse(note ?? "").trim();
  return transaction(() => {
    const l = get(id);
    if (on) {
      l.optIn = { at: now.toISOString(), note: text };
      log(l, "WhatsApp opt-in recorded" + (text ? ` · ${text}` : ""));
    } else {
      delete l.optIn;
      log(l, "WhatsApp opt-in withdrawn");
    }
    save(l);
    logSend(on ? "opt_in" : "opt_out", text || (on ? "Opt-in recorded" : "Opt-in withdrawn"), { leadId: id, channel: "whatsapp" }, now);
    activity(id, "consent", on ? "WhatsApp opt-in recorded" : "WhatsApp opt-in withdrawn", now);
    return get(id);
  });
}

/** Non-secret WhatsApp state for the settings page and message cards. */
export function whatsappStatus(s = getSettings()) {
  const mode = whatsappEffective(s);
  const live = mode === "cloud";
  const missingEnv = s.whatsappMode === "cloud" ? missingSettings("whatsapp", { ...s, whatsappLive: true }).filter((x) => x.includes("(server environment)")) : [];
  return {
    mode,
    selected: s.whatsappMode,
    live,
    configured: !!cloudConfig(),
    missingEnv,
    country: COUNTRIES.find((c) => c.iso === s.defaultCountry) ?? null,
    warnings: [
      ...(s.whatsappMode === "cloud" && !s.whatsappLive ? ["Cloud API is selected but not switched on. Nothing is sent."] : []),
      ...(live && missingEnv.length ? ["Cloud API is on but the server credentials are missing."] : []),
      ...(!s.defaultCountry && s.whatsappMode !== "mock" ? ["No default country: numbers without a country code are rejected."] : []),
    ],
  };
}
