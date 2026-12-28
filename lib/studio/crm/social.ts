import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, get, save, transaction } from "../store";
import { log, type Lead } from "../model";
import { draft } from "../outreach";
import { logSend } from "../messaging/log";
import { suppressedBy } from "../messaging/suppression";
import { oneLine, record } from "./util";

/**
 * Assisted Instagram and LinkedIn: Studio prepares the text and opens the profile; the owner sends it by hand and
 * then marks it as sent. Nothing here ever contacts those platforms.
 */
export const socialChannels = ["instagram", "linkedin"] as const;
export type SocialChannel = (typeof socialChannels)[number];
const host: Record<SocialChannel, RegExp> = {
  instagram: /(^|\.)instagram\.com$/i,
  linkedin: /(^|\.)linkedin\.com$/i,
};
const titled = { instagram: "Instagram", linkedin: "LinkedIn" } as const;

/** The profile address when it is an https page on the platform's own domain; anything else is not offered as a link. */
export function profileUrl(l: Lead, channel: SocialChannel) {
  const v = l.profile.social;
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" || u.username || u.password || !host[channel].test(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function blocker(l: Lead) {
  if (l.blocked) return "This business is marked do not contact";
  if (suppressedBy(l)) return "This business is on the suppression list";
  return "";
}

export function socialAssist(l: Lead, channel: SocialChannel, origin: string, sender: string) {
  const why = blocker(l);
  if (why) return { available: false as const, reason: why, text: "", url: null };
  try {
    const { body } = draft(l, titled[channel], origin, sender || "[your name]");
    return { available: true as const, reason: "", text: body, url: profileUrl(l, channel) };
  } catch (e) {
    return { available: false as const, reason: e instanceof Error ? e.message : "Unavailable", text: "", url: profileUrl(l, channel) };
  }
}

/** Call script from the generated "Call" draft; needs a current pitch like every draft. */
export function callScript(l: Lead, origin: string, sender: string) {
  const why = blocker(l);
  if (why) return { available: false as const, reason: why, text: "" };
  try {
    return { available: true as const, reason: "", text: draft(l, "Call", origin, sender || "[your name]").body };
  } catch (e) {
    return { available: false as const, reason: e instanceof Error ? e.message : "Unavailable", text: "" };
  }
}

const markInput = z.object({
  channel: z.enum(socialChannels),
  text: z.string().trim().min(1).max(3000),
  contactId: z.string().max(80).nullish(),
});

/** Records the owner's hand-sent message: a sent message row, the send log, counters, stage and follow-up. */
export function markSocialSent(leadId: string, input: unknown, now = new Date()) {
  const m = markInput.parse(input);
  const l0 = get(leadId);
  const why = blocker(l0);
  if (why) throw Error(why);
  if (m.contactId && !db().prepare("SELECT 1 FROM contacts WHERE id=? AND lead_id=?").get(m.contactId, leadId))
    throw Error("Contact not found for this lead");
  const id = randomUUID();
  transaction(() => {
    const t = now.toISOString();
    db()
      .prepare("INSERT INTO messages(id,lead_id,channel,kind,subject,body,status,sent_at,provider,created_at) VALUES(?,?,?,?,?,?,'sent',?,'assisted',?)")
      .run(id, leadId, m.channel, "first", "", m.text, t, t);
    logSend("sent", "Assisted · marked as sent by the owner", { leadId, messageId: id, channel: m.channel }, now);
    const l = get(leadId);
    l.sent++;
    l.channel = titled[m.channel];
    if (["New", "Qualified", "Demo ready"].includes(l.stage)) l.stage = "Contacted";
    if (!l.follow) l.follow = new Date(now.getTime() + 3 * 86400000).toISOString().slice(0, 10);
    log(l, `${titled[m.channel]} sent · ${oneLine(m.text, 80)}`);
    save(l);
    record(leadId, "message", `${titled[m.channel]} message sent by hand`, t);
  });
  return id;
}
