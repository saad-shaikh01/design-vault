import { z } from "zod";
import { db } from "../store";
import { getSettings } from "../messaging/settings";
import { LABELS, type ReplyLabel } from "./classify";
import { cleanLine } from "./clean";
import { answerReply, confirmAnswerSent } from "./answer";
import { hookStatus } from "./webhooks";
import { imapConfig, imapMissing, pollInbox } from "./imap";
import { confirmSuppress, dismissSuggestion, logReply, markAnswered, OUTCOMES } from "./intake";
import { getInbox, saveInbox } from "./settings";

export type InboxRow = {
  id: string;
  lead_id: string;
  channel: "email" | "whatsapp";
  subject: string;
  body: string;
  status: "replied" | "answered";
  created_at: string;
  from_addr: string | null;
  source: string | null;
  classification: ReplyLabel | null;
  optout_flag: number;
  outcome: string | null;
  answered_at: string | null;
  thread_id: string | null;
  name: string;
  stage: string;
  suppressed: number;
};
const cols = `m.id,m.lead_id,m.channel,m.subject,m.body,m.status,m.created_at,m.from_addr,m.source,m.classification,m.optout_flag,m.outcome,m.answered_at,m.thread_id,
  COALESCE(i.name,'Deleted lead') name,COALESCE(i.stage,'') stage,COALESCE(i.suppressed,0) suppressed`;

export type ThreadItem = {
  id: string;
  direction: "in" | "out";
  channel: string;
  subject: string;
  body: string;
  at: string;
  status: string;
  delivery: string | null;
  classification: string | null;
  source: string | null;
};

/** Everything said with one lead on one channel, oldest first: the conversation shown next to a reply. */
export function conversation(leadId: string, channel: string, limit = 60): ThreadItem[] {
  const rows = db()
    .prepare(
      `SELECT id,kind,channel,subject,body,status,delivery,classification,source,COALESCE(received_at,sent_at,created_at) at
       FROM messages WHERE lead_id=? AND channel=? AND ((kind='reply') OR status IN ('sent','replied','answered'))
       ORDER BY COALESCE(received_at,sent_at,created_at) DESC, rowid DESC LIMIT ?`,
    )
    .all(leadId, channel, limit) as (Omit<ThreadItem, "direction"> & { kind: string })[];
  return rows
    .reverse()
    .map(({ kind, ...r }) => ({ ...r, direction: kind === "reply" ? ("in" as const) : ("out" as const) }));
}

const PAGE = 25;
export function inboxGet(q: URLSearchParams) {
  const tab = q.get("tab") === "answered" ? "answered" : q.get("tab") === "unmatched" ? "unmatched" : "needs";
  const channel = q.get("channel") === "email" || q.get("channel") === "whatsapp" ? q.get("channel")! : "";
  const leadId = q.get("lead") ?? "";
  const page = Math.max(1, Number(q.get("page")) || 1);
  const status = tab === "answered" ? "answered" : "replied";
  const where = ["m.kind='reply'", "m.status=?"];
  const args: (string | number)[] = [status];
  if (channel) {
    where.push("m.channel=?");
    args.push(channel);
  }
  if (leadId) {
    where.push("m.lead_id=?");
    args.push(leadId);
  }
  const w = where.join(" AND ");
  const one = (sql: string, ...a: (string | number)[]) => (db().prepare(sql).get(...a) as { n: number }).n;
  const counts = {
    needs: one("SELECT count(*) n FROM messages WHERE kind='reply' AND status='replied'"),
    answered: one("SELECT count(*) n FROM messages WHERE kind='reply' AND status='answered'"),
    unmatched: one("SELECT count(*) n FROM inbox_unmatched WHERE dismissed=0"),
  };
  const rows =
    tab === "unmatched"
      ? []
      : (db()
          .prepare(`SELECT ${cols} FROM messages m LEFT JOIN leads_index i ON i.id=m.lead_id WHERE ${w} ORDER BY m.created_at DESC, m.rowid DESC LIMIT ? OFFSET ?`)
          .all(...args, PAGE, (page - 1) * PAGE) as InboxRow[]);
  const total = tab === "unmatched" ? counts.unmatched : one(`SELECT count(*) n FROM messages m WHERE ${w}`, ...args);
  const unmatched =
    tab === "unmatched"
      ? (db()
          .prepare("SELECT id,ts,source,channel,from_addr,subject,body FROM inbox_unmatched WHERE dismissed=0 ORDER BY ts DESC LIMIT ? OFFSET ?")
          .all(PAGE, (page - 1) * PAGE) as { id: string; ts: string; source: string; channel: string; from_addr: string; subject: string; body: string }[])
      : [];
  const selected = q.get("reply");
  let thread: { reply: InboxRow; items: ThreadItem[] } | null = null;
  if (selected) {
    const reply = db().prepare(`SELECT ${cols} FROM messages m LEFT JOIN leads_index i ON i.id=m.lead_id WHERE m.id=? AND m.kind='reply'`).get(selected) as InboxRow | undefined;
    if (reply) thread = { reply, items: conversation(reply.lead_id, reply.channel) };
  }
  return {
    tab,
    rows,
    unmatched,
    total,
    page,
    size: PAGE,
    counts,
    labels: LABELS,
    thread,
    sources: sources(),
  };
}

/** Where replies come from and whether each source is ready. Environment variable NAMES only. */
export function sources() {
  const st = getInbox();
  const hooks = hookStatus();
  const s = getSettings();
  return {
    manual: true,
    imap: {
      enabled: st.imapEnabled,
      configured: !!imapConfig(),
      missingEnv: imapMissing(),
      mailbox: st.mailbox,
      lastPollAt: st.lastPollAt,
      lastError: st.lastError,
      lastCount: st.lastCount,
    },
    resend: { configured: hooks.resend, path: "/api/studio/webhooks/resend", provider: s.emailProvider === "resend" },
    whatsapp: { configured: hooks.whatsapp && hooks.whatsappVerify, secret: hooks.whatsapp, verifyToken: hooks.whatsappVerify, path: "/api/studio/webhooks/whatsapp" },
  };
}

const id = z.string().min(1).max(80);
const outcome = z.enum(OUTCOMES).default("none");
export async function inboxPost(b: Record<string, unknown>, origin: string) {
  const op = z.string().parse(b.op);
  const ctx = { origin };
  let message = "";
  if (op === "log-reply") {
    const r = logReply(b);
    message = r.suppressed
      ? "Reply logged. The lead was suppressed and queued messages cancelled."
      : r.suggestSuppress
        ? "Reply logged. It looks like an opt-out: queued messages were cancelled. Confirm to suppress the lead."
        : r.stopped
          ? "Reply logged. The sequence was stopped."
          : "Reply logged";
    return { message, id: r.id, ...inboxGet(new URLSearchParams({ reply: r.id })) };
  }
  if (op === "answer") {
    const r = await answerReply(b, ctx);
    const d = r.dispatch;
    message = r.answered
      ? "Answer sent"
      : d.ok && d.status === "awaiting_confirmation"
        ? "WhatsApp link ready. Press Send in WhatsApp, then confirm it here."
        : !d.ok
          ? d.reason
          : "Answer not sent";
    return { message, result: r, ...inboxGet(new URLSearchParams()) };
  }
  if (op === "answer-confirm") {
    confirmAnswerSent(id.parse(b.replyId), id.parse(b.messageId), outcome.parse(b.outcome), ctx);
    message = "Marked as sent and answered";
  } else if (op === "mark-answered") {
    const r = markAnswered(id.parse(b.replyId), outcome.parse(b.outcome));
    message = r.moved ? "Marked as answered. The lead moved stage." : "Marked as answered";
  } else if (op === "confirm-suppress") {
    confirmSuppress(id.parse(b.replyId));
    message = "Lead suppressed. Nothing more will be sent to them.";
  } else if (op === "dismiss-suggestion") {
    dismissSuggestion(id.parse(b.replyId));
    message = "Opt-out suggestion dismissed";
  } else if (op === "dismiss-unmatched") {
    db().prepare("UPDATE inbox_unmatched SET dismissed=1 WHERE id=?").run(id.parse(b.id));
    message = "Message dismissed";
  } else if (op === "settings") {
    const patch: { imapEnabled?: boolean; mailbox?: string } = {};
    if (typeof b.imapEnabled === "boolean") patch.imapEnabled = b.imapEnabled;
    if (typeof b.mailbox === "string") patch.mailbox = cleanLine(b.mailbox, 80) || "INBOX";
    if (patch.imapEnabled && !imapConfig()) throw Error(`Set ${imapMissing().join(", ")} on the server first`);
    saveInbox(patch);
    message = patch.imapEnabled === false ? "Mailbox reading is off" : patch.imapEnabled ? "Mailbox reading is on (read-only)" : "Saved";
  } else if (op === "poll") {
    const r = await pollInbox();
    message = r.skipped === "off" ? "Mailbox reading is off" : r.skipped === "not_configured" ? "Mailbox is not configured on the server" : r.errors && !r.fetched ? "The mailbox could not be read. See the status below." : `Checked the mailbox · ${r.stored} new ${r.stored === 1 ? "reply" : "replies"}, ${r.bounces} bounces`;
  } else throw Error("Action unavailable");
  return { message, ...inboxGet(new URLSearchParams()) };
}
