import { z } from "zod";
import { db, get } from "../store";
import { createDraft, approve, getMessage } from "../messaging/messages";
import { dispatch, type DispatchResult } from "../messaging/dispatch";
import { confirmSent } from "../messaging/whatsapp-flow";
import { logSend } from "../messaging/log";
import { cleanLine } from "./clean";
import { markAnswered, OUTCOMES, type Outcome } from "./intake";

const input = z.object({
  replyId: z.string().min(1).max(80),
  body: z.string().trim().min(1, "Write your answer first").max(5000),
  subject: z.string().max(200).default(""),
  outcome: z.enum(OUTCOMES).default("none"),
});

type Reply = { id: string; lead_id: string; channel: "email" | "whatsapp"; subject: string; rfc_id: string | null; thread_id: string | null; status: string };
const getReply = (id: string) => {
  const r = db().prepare("SELECT id,lead_id,channel,subject,rfc_id,thread_id,status FROM messages WHERE id=? AND kind='reply'").get(id) as Reply | undefined;
  if (!r) throw Error("Reply not found");
  return r;
};

export const replySubject = (s: string) => {
  const t = cleanLine(s, 180);
  return /^re:/i.test(t) ? t : `Re: ${t || "your message"}`;
};

export type AnswerResult = {
  dispatch: DispatchResult;
  messageId: string;
  /** The reply is now answered (the message really went out). */
  answered: boolean;
};

/**
 * Sends the owner's answer to a reply. It is an explicit owner action on one message, so it goes through the same
 * guards as the Outbox Send button (suppression, caps, window, settings). The message is threaded: it carries
 * In-Reply-To/References for email and shares the thread id of the reply. Assisted WhatsApp returns the wa.me link
 * and waits for `confirmAnswerSent`.
 */
export async function answerReply(raw: unknown, ctx: { origin: string; now?: Date }): Promise<AnswerResult> {
  const v = input.parse(raw);
  const reply = getReply(v.replyId);
  get(reply.lead_id);
  const draft = createDraft(
    {
      leadId: reply.lead_id,
      channel: reply.channel,
      kind: "manual",
      subject: reply.channel === "email" ? replySubject(v.subject || reply.subject) : "",
      body: v.body,
    },
    ctx,
  );
  db().prepare("UPDATE messages SET parent_id=?,thread_id=?,in_reply_to=? WHERE id=?").run(reply.id, reply.thread_id ?? reply.id, reply.rfc_id, draft.id);
  approve([draft.id], ctx);
  logSend("answer", "Answer to a reply approved by the owner", { leadId: reply.lead_id, messageId: draft.id, channel: reply.channel }, ctx.now);
  const result = await dispatch(draft.id, { ...ctx, manual: true });
  const answered = result.ok && result.status === "sent";
  if (answered) markAnswered(reply.id, v.outcome as Outcome, ctx.now);
  return { dispatch: result, messageId: getMessage(draft.id).id, answered };
}

/** Assisted WhatsApp: the owner pressed Send in WhatsApp and confirms it here. */
export function confirmAnswerSent(replyId: string, messageId: string, outcome: Outcome, ctx: { origin: string; now?: Date }) {
  const reply = getReply(replyId);
  const m = getMessage(messageId);
  if (m.lead_id !== reply.lead_id) throw Error("That message belongs to another lead");
  confirmSent(messageId, ctx);
  markAnswered(replyId, outcome, ctx.now);
}
