import { randomBytes } from "node:crypto";
import { db } from "../store";

/** One stable unsubscribe token per lead (created on first use). */
export function unsubscribeToken(leadId: string) {
  const row = db()
    .prepare("SELECT token FROM unsubscribe_tokens WHERE lead_id=?")
    .get(leadId) as { token: string } | undefined;
  if (row) return row.token;
  const token = randomBytes(24).toString("hex");
  db()
    .prepare("INSERT INTO unsubscribe_tokens(token,lead_id,created_at) VALUES(?,?,?)")
    .run(token, leadId, new Date().toISOString());
  return token;
}
export const unsubscribeUrl = (origin: string, leadId: string) =>
  origin + "/u/" + unsubscribeToken(leadId);
export const tokenLead = (token: string) =>
  db()
    .prepare("SELECT lead_id,used_at FROM unsubscribe_tokens WHERE token=?")
    .get(token) as { lead_id: string; used_at: string | null } | undefined;
