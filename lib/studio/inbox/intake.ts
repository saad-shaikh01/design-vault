import { emit } from "../platform/webhooks";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, get, save, transaction } from "../store";
import { log, stages, type Lead } from "../model";
import { activity, logSend } from "../messaging/log";
import { cancelPending } from "../messaging/messages";
import { suppressLead } from "../messaging/optout";
import { getSettings } from "../messaging/settings";
import { normalisePhone } from "../messaging/whatsapp";
import { OPEN_STAGES, stopLeadSequences } from "../sequences/stop";
import { addressOf, cleanBody, cleanLine, snippet } from "./clean";
import { classifyReply, type Classification } from "./classify";
import { notifyReply } from "../notify/events";

export type Source = "manual" | "imap" | "resend" | "whatsapp";
export const OUTCOMES = ["none", "interested", "meeting", "lost"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export type InboundInput = {
  channel: "email" | "whatsapp";
  source: Source;
  /** Manual logging names the lead; automated sources are matched by thread and address. */
  leadId?: string;
  /** Sender: an email address or a phone number. */
  from?: string;
  subject?: string;
  text: string;
  html?: string;
  /** Unique id from the source (Message-ID, wamid). Receiving it twice stores it once. */
  externalId?: string;
  inReplyTo?: string;
  references?: string[];
  receivedAt?: Date;
  autoReply?: boolean;
  outcome?: Outcome;
  /** The owner confirmed the opt-out suggestion while logging. */
  confirmSuppress?: boolean;
};

export type IngestResult =
  | {
      status: "stored";
      id: string;
      leadId: string;
      threadId: string;
      /** running sequences stopped by this reply */
      stopped: number;
      classification: Classification;
      /** The lead is now suppressed. */
      suppressed: boolean;
      /** An opt-out phrase was found and the owner still has to confirm the suppression. */
      suggestSuppress: boolean;
      /** Queued messages cancelled because the text looks like an opt-out. */
      cancelled: number;
      stage: string;
    }
  | { status: "duplicate" }
  | { status: "unmatched"; id: string };

const rank = (s: string) => stages.indexOf(s as Lead["stage"]);
/** The stage a logged outcome leads to, or null when the lead is already past it (stages never move backwards by themselves). */
export function outcomeStage(current: Lead["stage"], outcome: Outcome): Lead["stage"] | null {
  if (outcome === "interested") return rank(current) < rank("Interested") ? "Interested" : null;
  if (outcome === "meeting") return rank(current) < rank("Meeting") ? "Meeting" : null;
  if (outcome === "lost") return ["Won", "Delivered", "Lost"].includes(current) ? null : "Lost";
  return null;
}
/** Applies an outcome to a lead in memory (the caller saves it). */
export function applyOutcome(l: Lead, outcome: Outcome) {
  const to = outcomeStage(l.stage, outcome);
  if (!to) return false;
  const from = l.stage;
  l.stage = to;
  if (!OPEN_STAGES.includes(to)) stopLeadSequences(l.id, `stage changed to ${to}`);
  log(l, `Stage ${from} → ${to} (reply outcome)`);
  return true;
}

type Parent = { id: string; lead_id: string; thread_id: string | null; channel: string; subject: string };

function parentByRefs(refs: string[], channel: string): Parent | undefined {
  const ids = [...new Set(refs.map((r) => r.replace(/^[\s<]+|[\s>]+$/g, "")).filter(Boolean))].slice(0, 30);
  for (const r of ids) {
    const m = db()
      .prepare(
        "SELECT id,lead_id,thread_id,channel,subject FROM messages WHERE kind!='reply' AND channel=? AND (rfc_id=? OR provider_id=?) ORDER BY created_at DESC LIMIT 1",
      )
      .get(channel, r, r) as Parent | undefined;
    if (m) return m;
  }
  return undefined;
}

const digits = (v: string) => v.replace(/\D/g, "");
/** Finds the lead behind a sender address or phone number. */
export function leadByContact(channel: "email" | "whatsapp", from: string): string | undefined {
  if (channel === "email") {
    const a = addressOf(from);
    if (!a) return undefined;
    const sentTo = db()
      .prepare("SELECT lead_id FROM messages WHERE channel='email' AND kind!='reply' AND recipient=? ORDER BY sent_at DESC LIMIT 1")
      .get(a) as { lead_id: string } | undefined;
    if (sentTo) return sentTo.lead_id;
    const row = db().prepare("SELECT id FROM leads_index WHERE lower(email)=? ORDER BY updated_at DESC LIMIT 1").get(a) as { id: string } | undefined;
    return row?.id;
  }
  const d = digits(from);
  if (d.length < 7) return undefined;
  const country = getSettings().defaultCountry;
  const tail = d.slice(-7);
  const rows = db()
    .prepare(
      "SELECT id,phone FROM leads_index WHERE has_phone=1 AND replace(replace(replace(replace(replace(phone,' ',''),'-',''),'+',''),'(',''),')','') LIKE ? ORDER BY updated_at DESC LIMIT 20",
    )
    .all("%" + tail) as { id: string; phone: string }[];
  for (const r of rows) {
    const p = normalisePhone(r.phone, country);
    if ((p.ok && p.digits === d) || digits(r.phone) === d) return r.id;
  }
  return undefined;
}

function latestSent(leadId: string, channel: string): Parent | undefined {
  return db()
    .prepare(
      "SELECT id,lead_id,thread_id,channel,subject FROM messages WHERE lead_id=? AND channel=? AND kind!='reply' AND status IN ('sent','replied') ORDER BY sent_at DESC LIMIT 1",
    )
    .get(leadId, channel) as Parent | undefined;
}

const manualInput = z.object({
  leadId: z.string().min(1).max(80),
  channel: z.enum(["email", "whatsapp"]),
  text: z.string().max(20000).default(""),
  subject: z.string().max(300).default(""),
  outcome: z.enum(OUTCOMES).default("none"),
  confirmSuppress: z.boolean().default(false),
});

/**
 * Stores one inbound message and applies everything a reply means: thread and lead matching, classification,
 * marking what it answers, stopping sequences, cancelling queued messages on an opt-out, suppression and the
 * stage outcome. One transaction, safe to call twice with the same externalId.
 */
export function ingestInbound(input: InboundInput, now = new Date()): IngestResult {
  const channel = input.channel;
  const text = cleanBody(input.text ?? "", input.html ?? "");
  const subject = cleanLine(input.subject ?? "");
  const external = input.externalId ? cleanLine(input.externalId, 300) : null;
  const received = input.receivedAt && !Number.isNaN(input.receivedAt.getTime()) && input.receivedAt <= now ? input.receivedAt : now;

  return transaction(() => {
    if (external && db().prepare("SELECT 1 FROM messages WHERE kind='reply' AND rfc_id=? AND channel=?").get(external, channel))
      return { status: "duplicate" } as const;

    const refs = [input.inReplyTo ?? "", ...(input.references ?? [])].filter(Boolean);
    let parent = refs.length ? parentByRefs(refs, channel) : undefined;
    const leadId = input.leadId ?? parent?.lead_id ?? (input.from ? leadByContact(channel, input.from) : undefined);
    let lead: Lead | undefined;
    if (leadId) {
      try {
        lead = get(leadId);
      } catch {
        lead = undefined;
      }
    }
    if (!lead) {
      const id = randomUUID();
      const ins = db()
        .prepare(
          "INSERT OR IGNORE INTO inbox_unmatched(id,ts,source,channel,from_addr,subject,body,rfc_id) VALUES(?,?,?,?,?,?,?,?)",
        )
        .run(id, received.toISOString(), input.source, channel, cleanLine(input.from ?? "", 120), subject, text, external);
      if (!ins.changes) return { status: "duplicate" } as const;
      logSend("reply_unmatched", `${channel} message from ${cleanLine(input.from ?? "unknown", 80)} matches no lead`, { channel }, now);
      return { status: "unmatched", id } as const;
    }
    if (!parent || parent.lead_id !== lead.id) parent = latestSent(lead.id, channel);

    const c = classifyReply(text, { autoReply: input.autoReply });
    const auto = c.label === "out_of_office";
    const id = randomUUID();
    const threadId = parent ? (parent.thread_id ?? parent.id) : id;
    // automated intake honours a bare "STOP" at once; everything else waits for the owner's confirmation
    const autoSuppress = c.optOut && !auto && ((c.bareOptOut && input.source !== "manual") || !!input.confirmSuppress);
    let cancelled = 0;
    let suppressed = false;
    let stopped = 0;

    db()
      .prepare(
        `INSERT INTO messages(id,lead_id,channel,kind,subject,body,status,created_at,received_at,from_addr,source,rfc_id,in_reply_to,parent_id,thread_id,classification,optout_flag,outcome,answered_at)
         VALUES(?,?,?, 'reply',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        lead.id,
        channel,
        subject,
        text,
        auto ? "answered" : "replied",
        received.toISOString(),
        received.toISOString(),
        cleanLine(input.from ?? "", 120) || null,
        input.source,
        external,
        cleanLine(input.inReplyTo ?? "", 300) || null,
        parent?.id ?? null,
        threadId,
        c.label,
        c.optOut ? 1 : 0,
        auto ? "auto" : null,
        auto ? now.toISOString() : null,
      );

    if (!auto) {
      // what the person answered counts as replied (reply rate), and the sequence has no reason to continue
      if (parent) db().prepare("UPDATE messages SET status='replied' WHERE id=? AND status='sent'").run(parent.id);
      stopped = stopLeadSequences(lead.id, c.optOut ? "opted out by reply" : "replied", now);
      lead.follow = "";
      if (c.optOut) cancelled = cancelPending(lead.id, "Possible opt-out in a reply", now);
      if (autoSuppress) {
        suppressLead(lead, "Opted out by reply" + (c.matched ? ` (“${c.matched.slice(0, 40)}”)` : ""), now);
        suppressed = true;
        db().prepare("UPDATE messages SET outcome='suppressed',status='answered',answered_at=? WHERE id=?").run(now.toISOString(), id);
      } else if (input.outcome && input.outcome !== "none") {
        applyOutcome(lead, input.outcome);
        db().prepare("UPDATE messages SET outcome=? WHERE id=?").run(input.outcome, id);
      }
      log(lead, `${channel === "email" ? "Email" : "WhatsApp"} reply${input.source === "manual" ? " logged" : " received"}${c.optOut ? " · looks like an opt-out" : ""}`);
      save(lead);
    }
    logSend("reply", `${auto ? "auto-reply" : c.label} · ${snippet(text, 100) || channel + " reply"}`, { leadId: lead.id, messageId: id, channel }, now);
    if (!auto) emit(db(), "reply.received", { leadId: lead.id, name: lead.profile.name, messageId: id, channel, classification: c.label }, now);
    activity(lead.id, auto ? "auto-reply" : "reply", `${channel === "email" ? "Email" : "WhatsApp"} ${auto ? "auto-reply" : "reply"}${input.source === "manual" ? " logged" : ""} · ${snippet(text, 100)}`, now);
    if (!auto) notifyReply(lead.id, channel, id, now);
    return {
      status: "stored",
      id,
      leadId: lead.id,
      threadId,
      stopped,
      classification: c,
      suppressed,
      suggestSuppress: c.optOut && !auto && !suppressed,
      cancelled,
      stage: lead.stage,
    } as const;
  });
}

/** The owner's "Log reply" (channel, text, outcome). The text may be empty for a phone call or a spoken answer. */
export function logReply(raw: unknown, now = new Date()) {
  const v = manualInput.parse(raw);
  get(v.leadId);
  const r = ingestInbound({ ...v, source: "manual" }, now);
  if (r.status !== "stored") throw Error("Reply could not be stored");
  return r;
}

/** Marks a reply handled outside Studio (or after sending), with an optional outcome that moves the lead. */
export function markAnswered(replyId: string, outcome: Outcome = "none", now = new Date()) {
  return transaction(() => {
    const m = db().prepare("SELECT id,lead_id,status FROM messages WHERE id=? AND kind='reply'").get(replyId) as
      | { id: string; lead_id: string; status: string }
      | undefined;
    if (!m) throw Error("Reply not found");
    db()
      .prepare("UPDATE messages SET status='answered',answered_at=COALESCE(answered_at,?),outcome=COALESCE(NULLIF(?,'none'),outcome,'answered') WHERE id=?")
      .run(now.toISOString(), outcome, m.id);
    let moved = false;
    try {
      const l = get(m.lead_id);
      moved = applyOutcome(l, outcome);
      if (moved) save(l);
    } catch {
      // lead deleted: the reply is still marked as handled
    }
    logSend("reply_answered", `Reply handled${outcome !== "none" ? " · " + outcome : ""}`, { leadId: m.lead_id, messageId: m.id }, now);
    activity(m.lead_id, "reply", "Reply handled" + (outcome !== "none" ? " · " + outcome : ""), now);
    return { moved };
  });
}

/** Owner confirmed the opt-out suggestion: suppress the lead, cancel what is queued. */
export function confirmSuppress(replyId: string, now = new Date()) {
  return transaction(() => {
    const m = db().prepare("SELECT id,lead_id FROM messages WHERE id=? AND kind='reply'").get(replyId) as { id: string; lead_id: string } | undefined;
    if (!m) throw Error("Reply not found");
    const l = get(m.lead_id);
    const changed = suppressLead(l, "Opted out by reply", now);
    save(l);
    db().prepare("UPDATE messages SET outcome='suppressed',status='answered',answered_at=COALESCE(answered_at,?),optout_flag=1 WHERE id=?").run(now.toISOString(), m.id);
    return { changed };
  });
}
/** Owner says the suggestion was a false alarm: clears the flag, nothing else changes. */
export function dismissSuggestion(replyId: string) {
  if (!db().prepare("UPDATE messages SET optout_flag=0 WHERE id=? AND kind='reply'").run(replyId).changes) throw Error("Reply not found");
}
