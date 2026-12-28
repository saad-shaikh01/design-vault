import { db } from "../store";
import type { Lead } from "../model";
import { oneLine } from "./util";

/**
 * The unified lead timeline: notes and status changes (stored on the lead), activity rows (tasks, calls, meetings,
 * contacts, fields, pitch views) and messages in both directions. Newest first by real time (offsets compared as
 * instants), ties broken by source and then by id so the order never flickers between loads.
 */
export type TimelineType =
  | "note"
  | "status"
  | "payment"
  | "pitch"
  | "task"
  | "call"
  | "meeting"
  | "message_out"
  | "message_in"
  | "contact"
  | "field"
  | "event";
export type TimelineItem = {
  ts: string;
  type: string;
  text: string;
  /** "in" for something the business sent us, "out" for what we sent */
  direction?: "in" | "out";
  channel?: string;
  id?: string;
};

const SOURCE_RANK = { event: 0, activity: 1, message: 2 } as const;
type Raw = TimelineItem & { _t: number; _src: keyof typeof SOURCE_RANK; _id: string };

const stageName = "(?:New|Qualified|Demo ready|Contacted|Interested|Meeting|Proposal|Won|Delivered|Lost)";
const stageOnly = new RegExp(`^${stageName}(?: · Follow up .*)?$`);
/** Classifies a note stored on the lead: stage changes and payment records are not plain notes. */
export function eventType(text: string): TimelineType {
  if (/^Stage .+ → /.test(text) || stageOnly.test(text)) return "status";
  if (/^Payment /.test(text)) return "payment";
  if (/^(Published new private link|Link revoked)/.test(text)) return "pitch";
  if (/^(Do not contact|Unsubscribed)/.test(text)) return "status";
  return "note";
}
const time = (v: string) => {
  const n = Date.parse(v);
  return Number.isNaN(n) ? 0 : n;
};
const activityType = (t: string): TimelineType =>
  t === "pitch_view"
    ? "pitch"
    : (["task", "call", "meeting", "contact", "field"] as const).includes(t as "task")
      ? (t as TimelineType)
      : "event";

type MsgRow = {
  id: string;
  channel: string;
  kind: string;
  subject: string;
  body: string;
  status: string;
  sent_at: string | null;
  received_at: string | null;
  scheduled_at: string | null;
  created_at: string;
  classification: string | null;
};
const names: Record<string, string> = { email: "Email", whatsapp: "WhatsApp", instagram: "Instagram", linkedin: "LinkedIn" };
const label = (c: string) => names[c] ?? c.charAt(0).toUpperCase() + c.slice(1);

export function unifiedTimeline(l: Lead, limit = 200, before?: string): TimelineItem[] {
  const d = db();
  const raw: Raw[] = [];
  const sentChannels = new Set(
    (
      d.prepare("SELECT DISTINCT channel FROM messages WHERE lead_id=? AND kind!='reply' AND status IN ('sent','replied','answered')").all(l.id) as {
        channel: string;
      }[]
    ).map((r) => r.channel),
  );
  l.events.forEach((e, i) => {
    // sends recorded through the messaging core already appear as message rows
    const m = /^(Email|WhatsApp|Instagram|LinkedIn) sent · /.exec(e.text);
    if (m && sentChannels.has(m[1].toLowerCase())) return;
    raw.push({ ts: e.date, type: eventType(e.text), text: e.text, _t: time(e.date), _src: "event", _id: String(1e6 - i).padStart(8, "0") });
  });
  for (const r of d.prepare("SELECT id,ts,type,detail FROM activity WHERE lead_id=? ORDER BY ts DESC, id DESC LIMIT ?").all(l.id, limit) as {
    id: number;
    ts: string;
    type: string;
    detail: string;
  }[]) {
    if (r.type === "message") continue; // message rows narrate themselves
    raw.push({ ts: r.ts, type: activityType(r.type), text: r.detail, _t: time(r.ts), _src: "activity", _id: String(r.id).padStart(12, "0") });
  }
  const msgs = d
    .prepare(
      "SELECT id,channel,kind,subject,body,status,sent_at,received_at,scheduled_at,created_at,classification FROM messages WHERE lead_id=? AND status NOT IN ('draft','approved','cancelled') ORDER BY created_at DESC LIMIT ?",
    )
    .all(l.id, limit) as MsgRow[];
  for (const m of msgs) {
    const inbound = m.kind === "reply";
    const ts = inbound ? (m.received_at ?? m.created_at) : (m.sent_at ?? m.scheduled_at ?? m.created_at);
    const subject = oneLine(m.subject || m.body, 120);
    const ch = label(m.channel);
    const text = inbound
      ? `${ch} reply received${m.classification === "out_of_office" ? " (auto-reply)" : ""} · ${subject}`
      : m.status === "scheduled"
        ? `${ch} scheduled · ${subject}`
        : m.status === "failed"
          ? `${ch} failed · ${subject}`
          : `${ch} sent · ${subject}`;
    raw.push({ ts, type: inbound ? "message_in" : "message_out", text, direction: inbound ? "in" : "out", channel: m.channel, id: m.id, _t: time(ts), _src: "message", _id: m.id });
  }
  const cut = before ? time(before) : Infinity;
  return raw
    .filter((r) => r._t < cut)
    .sort((a, b) => b._t - a._t || SOURCE_RANK[b._src] - SOURCE_RANK[a._src] || (a._id < b._id ? 1 : a._id > b._id ? -1 : 0))
    .slice(0, limit)
    .map(({ ts, type, text, direction, channel, id }) => ({ ts, type, text, ...(direction ? { direction, channel, id } : {}) }));
}
