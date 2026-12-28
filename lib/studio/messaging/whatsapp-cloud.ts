import type { ChannelAdapter, Message, SendContext } from "./adapter";
import { SendError } from "./send-error";
import { cloudConfig, normalisePhone } from "./whatsapp";
import { getSettings } from "./settings";

/**
 * WhatsApp Business Cloud API adapter (P5). Optional and off by default. It talks to the network
 * only through the injectable `fetch` below, so tests use a fake. The access token comes from the
 * server environment and is never stored, logged or returned to the browser.
 */
export type WaDeps = { fetch: typeof fetch };
const defaults: WaDeps = { fetch: (...a) => fetch(...a) };
let deps: WaDeps = defaults;
/** Tests inject a fake transport here (credentials are read from process.env). Call with no argument to restore. */
export function setWhatsappDeps(d?: Partial<WaDeps>) {
  deps = d ? { ...defaults, ...d } : defaults;
}

export type CloudContent =
  | { kind: "template"; name: string; language: string; params: string[] }
  | { kind: "text"; body: string };

/** The JSON body of the Graph API messages call. */
export function cloudPayload(toDigits: string, c: CloudContent) {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to: toDigits };
  if (c.kind === "text") return { ...base, type: "text", text: { preview_url: false, body: c.body } };
  return {
    ...base,
    type: "template",
    template: {
      name: c.name,
      language: { code: c.language },
      ...(c.params.length && {
        components: [{ type: "body", parameters: c.params.map((text) => ({ type: "text", text })) }],
      }),
    },
  };
}

/** Meta error codes that mean this number can never receive the message. */
const PERMANENT = new Set([131026, 131021, 131030, 131009]);

export function whatsappCloudAdapter(): ChannelAdapter {
  return {
    id: "whatsapp-cloud",
    channel: "whatsapp",
    validate(lead) {
      const p = normalisePhone(lead.profile.phone, getSettings().defaultCountry);
      return p.ok ? { ok: true } : { ok: false, reason: p.reason };
    },
    async send(_msg: Message, ctx: SendContext) {
      const cfg = cloudConfig();
      if (!cfg) throw new SendError("WhatsApp Cloud API credentials are missing on the server");
      if (!ctx.whatsapp) throw new SendError("No approved template is mapped for this message");
      const to = ctx.to.replace(/\D/g, "");
      const redact = (t: string) => t.split(cfg.token).join("[token]");
      let res: Response;
      try {
        res = await deps.fetch(`https://graph.facebook.com/${cfg.version}/${cfg.phoneId}/messages`, {
          method: "POST",
          headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
          body: JSON.stringify(cloudPayload(to, ctx.whatsapp)),
          signal: AbortSignal.timeout(20000),
        });
      } catch (e) {
        throw new SendError(redact("WhatsApp Cloud API unreachable: " + (e instanceof Error ? e.message : "network error")));
      }
      const body = (await res.json().catch(() => ({}))) as {
        messages?: { id?: string }[];
        error?: { message?: string; code?: number; error_data?: { details?: string } };
      };
      if (!res.ok) {
        const code = body.error?.code;
        const detail = body.error?.error_data?.details || body.error?.message || "request refused";
        throw new SendError(
          redact(`WhatsApp Cloud API refused the message (HTTP ${res.status}${code ? `, code ${code}` : ""}): ${detail}`).slice(0, 240),
          !!code && PERMANENT.has(code),
        );
      }
      const id = body.messages?.[0]?.id;
      if (!id) throw new SendError("WhatsApp Cloud API did not return a message id");
      return { providerId: id };
    },
  };
}

