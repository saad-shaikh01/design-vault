import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, get, transaction } from "../store";
import type { Lead } from "../model";
import type { Message } from "./adapter";
import { type Channel, dailyCap, getSettings, sentToday } from "./settings";
import { activeShare, renderForLead, type RenderContext } from "./vars";
import { unsubscribeUrl } from "./unsubscribe";
import { activity, logSend } from "./log";
import { getTemplate } from "./templates";
import { suppressedBy } from "./suppression";
import { normalisePhone } from "./whatsapp";

export type { Message };
export const MESSAGE_STATUSES = [
  "draft",
  "approved",
  "scheduled",
  "sending",
  "sent",
  "failed",
  "cancelled",
  "replied",
] as const;
const cols =
  "id,lead_id,channel,kind,subject,body,status,scheduled_at,sent_at,provider,provider_id,error,sequence_id,step,template_id,created_at";

export type Ctx = { origin: string; now?: Date };
export const renderContext = (c: Ctx): RenderContext => ({
  origin: c.origin,
  sender: getSettings().sender || "",
  now: (c.now ?? new Date()).getTime(),
  unsubscribe: (id) => unsubscribeUrl(c.origin, id),
});

export function getMessage(id: string) {
  const m = db().prepare(`SELECT ${cols} FROM messages WHERE id=?`).get(id) as
    | Message
    | undefined;
  if (!m) throw Error("Message not found");
  return m;
}

const channelSchema = z.enum(["email", "whatsapp"]);
const kindSchema = z.enum(["first", "followup", "manual"]);
const subjectSchema = z.string().trim().max(200).default("");
const bodySchema = z.string().trim().min(1, "Write a message first").max(5000);

/** Contact check shared by draft creation and bulk generation. */
export function recipientProblem(l: Lead, channel: Channel) {
  if (l.blocked) return "marked do not contact";
  if (suppressedBy(l)) return "on the suppression list";
  if (channel === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l.profile.email))
    return "no email address";
  if (channel === "whatsapp" && l.profile.phone.replace(/\D/g, "").length < 7)
    return "no phone number";
  if (channel === "whatsapp" && getSettings().whatsappMode !== "mock") {
    const p = normalisePhone(l.profile.phone, getSettings().defaultCountry);
    if (!p.ok) return "no usable WhatsApp number (" + p.reason + ")";
  }
  return "";
}

export type DraftInput = {
  leadId: unknown;
  channel: unknown;
  kind?: unknown;
  templateId?: unknown;
  subject?: unknown;
  body?: unknown;
  sequenceId?: string;
  step?: number;
};
/** Creates a draft from a template or from text. Unknown variables are rejected; known ones are rendered. */
export function createDraft(input: DraftInput, c: Ctx) {
  const l = get(z.uuid().parse(input.leadId));
  const channel = channelSchema.parse(input.channel);
  const problem = recipientProblem(l, channel);
  if (problem) throw Error(`${l.profile.name}: ${problem}`);
  let subject: string, body: string, kind: Message["kind"], templateId: string | null;
  if (input.templateId) {
    const t = getTemplate(z.string().parse(input.templateId));
    if (t.channel !== channel) throw Error("That template is for another channel");
    subject = t.subject;
    body = t.body;
    kind = t.kind === "followup" ? "followup" : "first";
    templateId = t.id;
  } else {
    subject = subjectSchema.parse(input.subject);
    body = bodySchema.parse(input.body);
    kind = kindSchema.parse(input.kind ?? "manual");
    templateId = null;
  }
  const [s, b] = renderForLead([subject, body], l, renderContext(c));
  if (channel === "email" && !s.trim()) throw Error("An email needs a subject");
  const id = randomUUID();
  transaction(() => {
    db()
      .prepare(
        `INSERT INTO messages(id,lead_id,channel,kind,subject,body,status,sequence_id,step,template_id,created_at) VALUES(?,?,?,?,?,?, 'draft',?,?,?,?)`,
      )
      .run(
        id,
        l.id,
        channel,
        kind,
        s.trim(),
        b.trim(),
        input.sequenceId ?? null,
        input.step ?? null,
        templateId,
        (c.now ?? new Date()).toISOString(),
      );
    logSend("draft", "Draft created" + (templateId ? " from " + templateId : ""), {
      leadId: l.id,
      messageId: id,
      channel,
    }, c.now);
    activity(l.id, "message", `Draft created · ${channel}`, c.now);
  });
  return getMessage(id);
}

export function updateDraft(id: string, input: { subject?: unknown; body?: unknown }, c: Ctx) {
  const m = getMessage(id);
  if (m.status !== "draft") throw Error("Only drafts can be edited. Reopen it first.");
  const l = get(m.lead_id);
  const subject = subjectSchema.parse(input.subject ?? m.subject);
  const body = bodySchema.parse(input.body ?? m.body);
  const [s, b] = renderForLead([subject, body], l, renderContext(c));
  if (m.channel === "email" && !s.trim()) throw Error("An email needs a subject");
  db().prepare("UPDATE messages SET subject=?,body=? WHERE id=?").run(s.trim(), b.trim(), id);
  logSend("edit", "Draft edited", { leadId: m.lead_id, messageId: id, channel: m.channel }, c.now);
  return getMessage(id);
}

function setStatus(
  m: Message,
  from: string[],
  to: string,
  extra: { scheduled_at?: string | null; error?: string | null } = {},
  c: Ctx,
  action: string,
  detail: string,
) {
  const r = db()
    .prepare(
      `UPDATE messages SET status=?,scheduled_at=?,error=? WHERE id=? AND status IN (${from.map(() => "?").join(",")})`,
    )
    .run(
      to,
      extra.scheduled_at === undefined ? m.scheduled_at : extra.scheduled_at,
      extra.error === undefined ? m.error : extra.error,
      m.id,
      ...from,
    );
  if (!r.changes) throw Error(`Cannot ${action} a ${m.status} message`);
  logSend(action, detail, { leadId: m.lead_id, messageId: m.id, channel: m.channel }, c.now);
}

function assertSendable(m: Message) {
  const l = get(m.lead_id);
  const p = recipientProblem(l, m.channel);
  if (p) throw Error(`${l.profile.name}: ${p}`);
  return l;
}
/** draft → approved. Explicit owner action; nothing is sent by approving. */
export function approve(ids: string[], c: Ctx) {
  return transaction(() =>
    ids.map((id) => {
      const m = getMessage(id);
      assertSendable(m);
      setStatus(m, ["draft"], "approved", { scheduled_at: null }, c, "approve", "Approved by owner");
      return getMessage(id);
    }),
  );
}
/** draft/approved → scheduled for `at` (ISO). */
export function schedule(ids: string[], at: unknown, c: Ctx) {
  const when = z.iso.datetime({ offset: true }).parse(at);
  return transaction(() =>
    ids.map((id) => {
      const m = getMessage(id);
      assertSendable(m);
      setStatus(m, ["draft", "approved", "scheduled"], "scheduled", { scheduled_at: when }, c, "schedule", "Scheduled for " + when);
      return getMessage(id);
    }),
  );
}
/** approved/scheduled → draft so it can be edited again. */
export function reopen(id: string, c: Ctx) {
  setStatus(getMessage(id), ["approved", "scheduled"], "draft", { scheduled_at: null }, c, "reopen", "Moved back to draft");
  return getMessage(id);
}
export function cancel(ids: string[], c: Ctx) {
  return transaction(() =>
    ids.map((id) => {
      setStatus(getMessage(id), ["draft", "approved", "scheduled", "failed"], "cancelled", { scheduled_at: null }, c, "cancel", "Cancelled by owner");
      return getMessage(id);
    }),
  );
}
export function retry(id: string, c: Ctx) {
  setStatus(getMessage(id), ["failed"], "draft", { error: null, scheduled_at: null }, c, "retry", "Returned to draft after a failure");
  return getMessage(id);
}
export function deleteMessage(id: string) {
  const m = getMessage(id);
  if (!["draft", "cancelled"].includes(m.status)) throw Error("Only drafts and cancelled messages can be deleted");
  db().prepare("DELETE FROM messages WHERE id=?").run(id);
  logSend("delete", "Message deleted", { leadId: m.lead_id, messageId: id, channel: m.channel });
}

/** Cancels drafts and anything approved or scheduled for a lead (opt-out, do not contact). */
export function cancelPending(leadId: string, reason: string, now = new Date()) {
  const rows = db()
    .prepare(
      "SELECT id,channel FROM messages WHERE lead_id=? AND status IN ('draft','approved','scheduled')",
    )
    .all(leadId) as { id: string; channel: string }[];
  for (const r of rows) {
    db()
      .prepare("UPDATE messages SET status='cancelled',scheduled_at=NULL,error=? WHERE id=?")
      .run(reason, r.id);
    logSend("cancel", reason, { leadId, messageId: r.id, channel: r.channel }, now);
  }
  return rows.length;
}

export type MessageRow = Message & {
  lead_name: string;
  lead_email: string;
  lead_phone: string;
};
export type MessageQuery = {
  status?: string;
  channel?: string;
  leadId?: string;
  page?: number;
  size?: number;
};
export function listMessages(q: MessageQuery = {}) {
  const where: string[] = ["m.kind != 'reply'"];
  const args: (string | number)[] = [];
  if (q.status && q.status !== "all") {
    const statuses = q.status.split(",").filter((s) => (MESSAGE_STATUSES as readonly string[]).includes(s));
    if (statuses.length) {
      where.push(`m.status IN (${statuses.map(() => "?").join(",")})`);
      args.push(...statuses);
    }
  }
  if (q.channel === "email" || q.channel === "whatsapp") {
    where.push("m.channel=?");
    args.push(q.channel);
  }
  if (q.leadId) {
    where.push("m.lead_id=?");
    args.push(q.leadId);
  }
  const size = Math.min(100, Math.max(1, q.size ?? 25));
  const page = Math.max(1, q.page ?? 1);
  const w = where.join(" AND ");
  const total = (
    db().prepare(`SELECT count(*) n FROM messages m WHERE ${w}`).get(...args) as { n: number }
  ).n;
  const rows = db()
    .prepare(
      `SELECT ${cols.split(",").map((c) => "m." + c).join(",")},COALESCE(i.name,'Deleted lead') lead_name,COALESCE(i.email,'') lead_email,COALESCE(i.phone,'') lead_phone
       FROM messages m LEFT JOIN leads_index i ON i.id=m.lead_id WHERE ${w}
       ORDER BY CASE m.status WHEN 'draft' THEN 0 WHEN 'approved' THEN 1 WHEN 'scheduled' THEN 2 ELSE 3 END, COALESCE(m.sent_at,m.scheduled_at,m.created_at) DESC, m.rowid DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...args, size, (page - 1) * size) as MessageRow[];
  return { messages: rows, total, page, size };
}
export function messageCounts() {
  const rows = db()
    .prepare("SELECT status,count(*) n FROM messages WHERE kind != 'reply' GROUP BY status")
    .all() as { status: string; n: number }[];
  const out: Record<string, number> = Object.fromEntries(MESSAGE_STATUSES.map((s) => [s, 0]));
  for (const r of rows) out[r.status] = r.n;
  return out;
}
export const messagesForLead = (leadId: string) =>
  listMessages({ leadId, size: 50 }).messages;

/** Recipient list and caps shown before a batch is approved. */
export function batchPlan(ids: string[], now = new Date()) {
  const s = getSettings();
  const used = sentToday(now, s);
  const items = ids.map((id) => {
    const m = getMessage(id);
    const l = get(m.lead_id);
    const problem = recipientProblem(l, m.channel);
    return {
      id,
      leadId: l.id,
      name: l.profile.name,
      channel: m.channel,
      to: m.channel === "email" ? l.profile.email : l.profile.phone,
      problem,
      linkOk: m.kind === "manual" || !!activeShare(l, now.getTime()),
    };
  });
  const caps = (["email", "whatsapp"] as Channel[]).map((c) => ({
    channel: c,
    cap: dailyCap(c, s),
    used: used[c],
    queued: items.filter((i) => i.channel === c && !i.problem).length,
  }));
  return { items, caps };
}
