import { z } from "zod";
import { dailyCap, getSettings, missingSettings, saveSettings, sentToday } from "./settings";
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

const ids = z.array(z.string().min(1).max(80)).min(1).max(200);

/** Mode and readiness shown on every messaging screen. */
export function messagingStatus(now = new Date()) {
  const s = getSettings();
  const used = sentToday(now, s);
  return {
    mode: "mock" as const,
    settings: s,
    ready: { email: missingSettings("email", s), whatsapp: missingSettings("whatsapp", s) },
    caps: {
      email: { used: used.email, cap: dailyCap("email", s) },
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
    const r = await dispatch(z.string().parse(b.id), { ...c, manual: true });
    return { result: r, message: r.ok ? "Sent to the mock outbox" : r.reason, message_row: getMessage(z.string().parse(b.id)), ...messagesGet(new URLSearchParams()) };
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
export function messagingPost(b: Record<string, unknown>) {
  const op = z.string().parse(b.op);
  let message = "";
  if (op === "settings") {
    saveSettings(b);
    message = "Settings saved";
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
