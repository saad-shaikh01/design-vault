import { z } from "zod";
import {
  dailyCap,
  getSettings,
  missingCredentials,
  missingSettings,
  realEmail,
  saveSettings,
  sentToday,
  zoned,
} from "./settings";
import { bounceStats, recordBounce } from "./compliance";
import { providerConfigured } from "./email";
import { sendTestEmail } from "./test-email";
import {
  approve,
  batchPlan,
  cancel,
  createDraft,
  deleteMessage,
  getMessage,
  listMessages,
  messageCounts,
  reopen,
  retry,
  schedule,
  updateDraft,
} from "./messages";
import { dispatch } from "./dispatch";
import { mockOutbox } from "./adapter";
import { addSuppression, listSuppression, removeSuppression } from "./suppression";
import { deleteTemplate, listTemplates, previewTemplate, saveTemplate, validateTemplate } from "./templates";
import { VARIABLES } from "./vars";
import { readLog } from "./log";
import { confirmSent, setOptIn, whatsappStatus } from "./whatsapp-flow";
import { COUNTRIES } from "./whatsapp";

const ids = z.array(z.string().min(1).max(80)).min(1).max(200);

/** Provider state for the settings page. Names of missing environment variables only, never values. */
export function emailStatus(s = getSettings(), now = new Date()) {
  const provider = s.emailProvider;
  const bounces = bounceStats(now);
  const configured = provider === "mock" ? false : providerConfigured(provider);
  const live = realEmail(s);
  return {
    provider,
    live,
    configured,
    missingEnv: provider === "mock" ? [] : missingCredentials(provider),
    warmupLimit: live && s.warmup ? dailyCap("email", s, now) : null,
    warmupDay: s.warmupStart
      ? Math.round((Date.parse(zoned(now, s.timezone).date) - Date.parse(s.warmupStart)) / 86400000) + 1
      : null,
    bounces,
    warnings: [
      ...(live && !configured ? ["Real sending is on but the provider credentials are missing on the server."] : []),
      ...(bounces.spike
        ? [`Bounce spike: ${bounces.hard} hard bounces from ${bounces.sent} emails in 7 days. Check list quality before sending more.`]
        : []),
    ],
  };
}

/** Mode and readiness shown on every messaging screen. */
export function messagingStatus(now = new Date()) {
  const s = getSettings();
  const used = sentToday(now, s);
  return {
    /** "mock": nothing is delivered. "live": email goes to a real provider. */
    mode: realEmail(s) ? ("live" as const) : ("mock" as const),
    email: emailStatus(s, now),
    whatsapp: { ...whatsappStatus(s), countries: COUNTRIES },
    settings: s,
    ready: { email: missingSettings("email", s), whatsapp: missingSettings("whatsapp", s) },
    caps: {
      email: { used: used.email, cap: dailyCap("email", s, now) },
      whatsapp: { used: used.whatsapp, cap: dailyCap("whatsapp", s) },
    },
  };
}

export function messagesGet(q: URLSearchParams) {
  const size = Number(q.get("size")) || 25;
  return {
    ...listMessages({
      status: q.get("status") ?? undefined,
      channel: q.get("channel") ?? undefined,
      leadId: q.get("lead") ?? undefined,
      page: Number(q.get("page")) || 1,
      size,
    }),
    counts: messageCounts(),
    status: messagingStatus(),
  };
}

export async function messagesPost(b: Record<string, unknown>, origin: string) {
  const op = z.string().parse(b.op);
  const c = { origin };
  let message = "";
  if (op === "create") {
    const m = createDraft(b as never, c);
    message = "Draft saved";
    return { message, id: m.id, ...messagesGet(new URLSearchParams()) };
  }
  if (op === "update") {
    updateDraft(z.string().parse(b.id), b, c);
    message = "Draft saved";
  } else if (op === "approve") {
    const n = approve(ids.parse(b.ids), c).length;
    message = `${n} ${n === 1 ? "message" : "messages"} approved`;
  } else if (op === "schedule") {
    const n = schedule(ids.parse(b.ids), b.at, c).length;
    message = `${n} ${n === 1 ? "message" : "messages"} scheduled`;
  } else if (op === "reopen") {
    reopen(z.string().parse(b.id), c);
    message = "Moved back to draft";
  } else if (op === "cancel") {
    const n = cancel(ids.parse(b.ids), c).length;
    message = `${n} ${n === 1 ? "message" : "messages"} cancelled`;
  } else if (op === "retry") {
    retry(z.string().parse(b.id), c);
    message = "Returned to draft";
  } else if (op === "delete") {
    deleteMessage(z.string().parse(b.id));
    message = "Message deleted";
  } else if (op === "plan") {
    return batchPlan(ids.parse(b.ids));
  } else if (op === "send") {
    const id = z.string().parse(b.id);
    const r = await dispatch(id, { ...c, manual: true });
    const m = getMessage(id);
    const message = !r.ok
      ? r.reason
      : r.status === "awaiting_confirmation"
        ? "WhatsApp link ready. Press Send in WhatsApp, then mark it as sent here."
        : m.provider === "mock"
          ? "Sent to the mock outbox"
          : m.channel === "whatsapp"
            ? "WhatsApp message sent"
            : "Email sent";
    return { result: r, message, message_row: m, ...messagesGet(new URLSearchParams()) };
  } else if (op === "mark-sent") {
    confirmSent(z.string().parse(b.id), c);
    message = "Marked as sent";
  } else throw Error("Action unavailable");
  return { message, ...messagesGet(new URLSearchParams()) };
}

export const templatesGet = () => ({
  templates: listTemplates(),
  variables: VARIABLES,
});
export function templatesPost(b: Record<string, unknown>) {
  const op = z.string().parse(b.op);
  if (op === "save") {
    const t = saveTemplate(b);
    return { template: t, message: "Template saved", ...templatesGet() };
  }
  if (op === "delete") {
    deleteTemplate(z.string().parse(b.id));
    return { message: "Template deleted", ...templatesGet() };
  }
  if (op === "preview") {
    const t = z.object({ channel: z.string(), subject: z.string().max(200).default(""), body: z.string().max(5000) }).parse(b);
    validateTemplate(t);
    return previewTemplate(t);
  }
  throw Error("Action unavailable");
}

export function messagingGet() {
  return {
    ...messagingStatus(),
    suppression: listSuppression(),
    outbox: mockOutbox().slice(-20).reverse(),
    log: readLog({ limit: 30 }),
  };
}
export async function messagingPost(b: Record<string, unknown>, origin = "http://localhost:3000") {
  const op = z.string().parse(b.op);
  let message = "";
  if (op === "settings") {
    saveSettings(b);
    message = "Settings saved";
  } else if (op === "test-email") {
    const r = await sendTestEmail(z.string().parse(b.to), origin);
    return {
      message: r.delivered
        ? "Test email sent. Check your inbox."
        : "Test email written to the mock outbox. Nothing was delivered.",
      ...messagingGet(),
    };
  } else if (op === "opt-in") {
    const on = z.boolean().parse(b.optIn);
    setOptIn(b.leadId, on, b.note);
    message = on ? "WhatsApp opt-in recorded" : "WhatsApp opt-in withdrawn";
  } else if (op === "bounce") {
    const r = recordBounce({
      email: z.string().parse(b.email),
      kind: z.enum(["hard", "soft"]).parse(b.kind),
      detail: z.string().max(300).default("").parse(b.detail ?? ""),
    });
    message = r.suppressed
      ? `Address suppressed${r.cancelled ? ` · ${r.cancelled} queued cancelled` : ""}`
      : "Soft bounce recorded";
  } else if (op === "suppress") {
    addSuppression(
      z.enum(["email", "phone", "domain"]).parse(b.kind),
      z.string().parse(b.value),
      z.string().max(200).default("").parse(b.reason ?? ""),
    );
    message = "Added to the suppression list";
  } else if (op === "unsuppress") {
    removeSuppression(z.string().parse(b.key));
    message = "Removed from the suppression list";
  } else throw Error("Action unavailable");
  return { message, ...messagingGet() };
}
