import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, get, transaction } from "../store";
import { activity, logSend } from "./log";
import { stopLeadSequences } from "../sequences/stop";

const input = z.object({
  leadId: z.string().min(1).max(80),
  channel: z.enum(["email", "whatsapp"]),
  text: z.string().trim().max(5000).default(""),
});

/**
 * Minimal "log reply" used by sequences (P7 builds the inbox on top of it): stores the inbound message,
 * marks the latest message we sent on that channel as replied, and stops the lead's running sequences.
 */
export function logReply(raw: unknown, now = new Date()) {
  const v = input.parse(raw);
  get(v.leadId);
  return transaction(() => {
    const id = randomUUID();
    db()
      .prepare("INSERT INTO messages(id,lead_id,channel,kind,subject,body,status,created_at) VALUES(?,?,?, 'reply','',?, 'replied',?)")
      .run(id, v.leadId, v.channel, v.text, now.toISOString());
    db()
      .prepare(
        "UPDATE messages SET status='replied' WHERE id=(SELECT id FROM messages WHERE lead_id=? AND channel=? AND kind!='reply' AND status='sent' ORDER BY sent_at DESC LIMIT 1)",
      )
      .run(v.leadId, v.channel);
    logSend("reply", v.text.slice(0, 120) || `${v.channel} reply logged`, { leadId: v.leadId, messageId: id, channel: v.channel }, now);
    activity(v.leadId, "reply", `${v.channel} reply logged`, now);
    const stopped = stopLeadSequences(v.leadId, "replied", now);
    return { id, stopped };
  });
}
