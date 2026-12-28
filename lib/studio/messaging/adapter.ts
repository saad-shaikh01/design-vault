import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Lead } from "../model";
import { getSettings, realEmail, whatsappEffective, type Channel } from "./settings";
import { normalisePhone } from "./whatsapp";
import { whatsappCloudAdapter, type CloudContent } from "./whatsapp-cloud";
import { realEmailAdapter } from "./email";
export { SendError } from "./send-error";

export type Message = {
  id: string;
  lead_id: string;
  channel: Channel;
  kind: "first" | "followup" | "reply" | "manual";
  subject: string;
  body: string;
  status: string;
  scheduled_at: string | null;
  sent_at: string | null;
  provider: string | null;
  provider_id: string | null;
  error: string | null;
  sequence_id: string | null;
  step: number | null;
  template_id: string | null;
  created_at: string;
};

export type SendContext = {
  to: string;
  /** final text: body plus the sender, postal address and unsubscribe footer for email */
  subject: string;
  text: string;
  sender: string;
  postalAddress: string;
  unsubscribeUrl: string;
  headers: Record<string, string>;
  /** email only: HTML alternative, From and Reply-To (P4). The mock ignores them. */
  html?: string;
  from?: string;
  replyTo?: string;
  /** WhatsApp Cloud only: the approved template (or in-window text) to send. */
  whatsapp?: CloudContent;
};

export interface ChannelAdapter {
  id: "email-smtp" | "email-resend" | "whatsapp-assisted" | "whatsapp-cloud" | "mock";
  channel: Channel;
  validate(lead: Lead): { ok: true } | { ok: false; reason: string };
  /** Optional asynchronous check before sending (for email: an MX lookup). */
  verify?(lead: Lead): Promise<{ ok: true } | { ok: false; reason: string; retryable?: boolean }>;
  send(msg: Message, ctx: SendContext): Promise<{ providerId: string }>;
}

export type MockEntry = {
  providerId: string;
  at: string;
  messageId: string;
  channel: Channel;
  to: string;
  subject: string;
  text: string;
  headers: Record<string, string>;
};
const outbox: MockEntry[] = [];
let counter = 0;
/** Messages the mock adapter "sent" in this process (tests inspect this). */
export const mockOutbox = () => outbox;
export function resetMockOutbox() {
  outbox.length = 0;
  counter = 0;
}

/** Stores messages in memory and in <STUDIO_DIR>/mock-outbox.jsonl. Nothing leaves the machine. */
function mock(channel: Channel): ChannelAdapter {
  return {
    id: "mock",
    channel,
    validate(lead) {
      if (channel === "email")
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.profile.email)
          ? { ok: true }
          : { ok: false, reason: "This lead has no valid email address" };
      return lead.profile.phone.replace(/\D/g, "").length >= 7
        ? { ok: true }
        : { ok: false, reason: "This lead has no valid phone number" };
    },
    async send(msg, ctx) {
      const entry: MockEntry = {
        providerId: "mock-" + ++counter,
        at: new Date().toISOString(),
        messageId: msg.id,
        channel,
        to: ctx.to,
        subject: ctx.subject,
        text: ctx.text,
        headers: ctx.headers,
      };
      outbox.push(entry);
      if (process.env.STUDIO_MOCK_OUTBOX !== "memory") {
        const dir = process.env.STUDIO_DIR || ".studio";
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        appendFileSync(join(dir, "mock-outbox.jsonl"), JSON.stringify(entry) + "\n");
      }
      return { providerId: entry.providerId };
    },
  };
}
/**
 * Assisted WhatsApp: Studio never sends. dispatch() stops after the guards and returns a wa.me link;
 * the owner presses Send in WhatsApp and then confirms in Studio. send() therefore always refuses.
 */
const assisted: ChannelAdapter = {
  id: "whatsapp-assisted",
  channel: "whatsapp",
  validate(lead) {
    const p = normalisePhone(lead.profile.phone, getSettings().defaultCountry);
    return p.ok ? { ok: true } : { ok: false, reason: p.reason };
  },
  async send() {
    throw Error("Assisted WhatsApp messages are sent by the owner in WhatsApp, not by Studio");
  },
};
let override: Partial<Record<Channel, ChannelAdapter>> = {};
/** Tests and later phases replace adapters here; the mock is the default. */
export function setAdapters(a: Partial<Record<Channel, ChannelAdapter>>) {
  override = a;
}
/** The adapter in force. Mock unless the owner configured a provider and switched real sending on. */
export function adapterFor(channel: Channel): ChannelAdapter {
  if (override[channel]) return override[channel]!;
  if (channel === "email") {
    const s = getSettings();
    if (realEmail(s)) return realEmailAdapter(s.emailProvider as "smtp" | "resend");
  }
  if (channel === "whatsapp") {
    const mode = whatsappEffective();
    if (mode === "cloud") return whatsappCloudAdapter();
    if (mode === "assisted") return assisted;
  }
  return mock(channel);
}
