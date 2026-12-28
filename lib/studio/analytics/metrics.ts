import { db } from "../store";
import { stages } from "../model";

/**
 * Analytics computed only from real tables: leads_index, messages (outbound sends and inbound replies),
 * bounces and send_log. Nothing is estimated; a group with no sends has no rate (null), never 0 %.
 */
export const RANGES = ["7", "30", "90", "all"] as const;
export type Range = (typeof RANGES)[number];
export const GROUPS = ["sequence", "template", "industry", "channel"] as const;
export type Group = (typeof GROUPS)[number];

export const parseRange = (v: unknown): Range => ((RANGES as readonly string[]).includes(String(v)) ? (String(v) as Range) : "30");
export const rangeStart = (range: Range, now = new Date()) =>
  range === "all" ? "" : new Date(now.getTime() - Number(range) * 86_400_000).toISOString();

const rank = (s: string) => stages.indexOf(s as (typeof stages)[number]);
const open = (s: string) => s !== "Lost" && rank(s) >= 0;
/** Stage reached evidence: the lead is currently at or past `at` and was not lost. */
const atLeast = (stage: string, at: (typeof stages)[number]) => open(stage) && rank(stage) >= rank(at);

export type FunnelStep = { key: string; label: string; count: number; ofPrevious: number | null; ofLeads: number | null };
export type GroupRow = {
  key: string;
  label: string;
  sent: number;
  reached: number;
  replied: number;
  meetings: number;
  bounced: number;
  replyRate: number | null;
  meetingRate: number | null;
  lowSample: boolean;
};
export type Analytics = {
  range: Range;
  since: string;
  generatedAt: string;
  totals: { leads: number; sent: number; reached: number; replied: number; meetings: number; lost: number; won: number; bounced: number };
  funnel: FunnelStep[];
  groups: Record<Group, GroupRow[]>;
  reconciliation: { messagesSent: number; logSent: number; matches: boolean; viaMock: number };
};

type SentRow = {
  id: string;
  lead_id: string;
  channel: string;
  sequence_id: string | null;
  template_id: string | null;
  sent_at: string;
  provider: string | null;
  industry: string | null;
  bounced: number;
};
const ratio = (a: number, b: number) => (b ? a / b : null);

/** Leads with a real (non auto-reply) inbound message: last reply time and whether a meeting or interest was logged. */
function replyEvidence() {
  const rows = db()
    .prepare(
      `SELECT lead_id, MAX(COALESCE(received_at,created_at)) last_at,
         MAX(outcome='meeting') meeting, MAX(outcome IN ('interested','meeting')) interested
       FROM messages WHERE kind='reply' AND COALESCE(classification,'')!='out_of_office'
       GROUP BY lead_id`,
    )
    .all() as { lead_id: string; last_at: string; meeting: number; interested: number }[];
  return new Map(rows.map((r) => [r.lead_id, r]));
}

export function analytics(range: Range = "30", now = new Date()): Analytics {
  const since = rangeStart(range, now);
  const replies = replyEvidence();
  const leads = db()
    .prepare(`SELECT id,stage,industry,sent,created FROM leads_index ${since ? "WHERE created >= ?" : ""}`)
    .all(...(since ? [since] : [])) as { id: string; stage: string; industry: string; sent: number; created: string }[];

  const sentRows = db()
    .prepare(
      `SELECT m.id,m.lead_id,m.channel,m.sequence_id,m.template_id,m.sent_at,m.provider,NULLIF(i.industry,'') industry,
         EXISTS(SELECT 1 FROM bounces b WHERE b.message_id=m.id) bounced
       FROM messages m LEFT JOIN leads_index i ON i.id=m.lead_id
       WHERE m.kind!='reply' AND m.status IN ('sent','replied') AND m.sent_at IS NOT NULL ${since ? "AND m.sent_at >= ?" : ""}`,
    )
    .all(...(since ? [since] : [])) as SentRow[];
  const stageOf = new Map(
    (db().prepare("SELECT id,stage FROM leads_index").all() as { id: string; stage: string }[]).map((r) => [r.id, r.stage]),
  );
  const meetingLead = (id: string) => !!replies.get(id)?.meeting || atLeast(stageOf.get(id) ?? "", "Meeting");

  // funnel: "ever reached" evidence per lead, from messages, replies and the current stage
  const sentLeads = new Set(
    (db().prepare("SELECT DISTINCT lead_id FROM messages WHERE kind!='reply' AND status IN ('sent','replied') AND sent_at IS NOT NULL").all() as { lead_id: string }[]).map((r) => r.lead_id),
  );
  const count = { contacted: 0, replied: 0, interested: 0, meeting: 0, proposal: 0, won: 0, lost: 0 };
  for (const l of leads) {
    const r = replies.get(l.id);
    const won = l.stage === "Won" || l.stage === "Delivered";
    const proposal = won || atLeast(l.stage, "Proposal");
    const meeting = proposal || !!r?.meeting || atLeast(l.stage, "Meeting");
    const interested = meeting || !!r?.interested || atLeast(l.stage, "Interested");
    // later evidence implies the earlier steps, so every step is a subset of the one it follows
    const contacted = interested || !!r || sentLeads.has(l.id) || l.sent > 0 || atLeast(l.stage, "Contacted");
    if (contacted) count.contacted++;
    if (r) count.replied++;
    if (interested) count.interested++;
    if (meeting) count.meeting++;
    if (proposal) count.proposal++;
    if (won) count.won++;
    if (l.stage === "Lost") count.lost++;
  }
  const steps: [string, string, number][] = [
    ["leads", "Leads", leads.length],
    ["contacted", "Contacted", count.contacted],
    ["replied", "Replied", count.replied],
    ["interested", "Interested", count.interested],
    ["meeting", "Meeting", count.meeting],
    ["proposal", "Proposal", count.proposal],
    ["won", "Won", count.won],
  ];
  const funnel: FunnelStep[] = steps.map(([key, label, n], i) => ({
    key,
    label,
    count: n,
    // Replied and Interested both branch from Contacted; the rest follow the step before
    ofPrevious: i ? ratio(n, steps[key === "interested" ? 1 : i - 1][2]) : null,
    ofLeads: i ? ratio(n, leads.length) : null,
  }));

  // names for grouping
  const names = (sql: string) => new Map((db().prepare(sql).all() as { id: string; name: string }[]).map((r) => [r.id, r.name]));
  const sequenceName = names("SELECT id,name FROM sequences");
  const templateName = names("SELECT id,name FROM templates");
  const keyOf: Record<Group, (r: SentRow) => [string, string]> = {
    sequence: (r) => (r.sequence_id ? [r.sequence_id, sequenceName.get(r.sequence_id) ?? "Deleted sequence"] : ["", "Not in a sequence"]),
    template: (r) => (r.template_id ? [r.template_id, templateName.get(r.template_id) ?? "Deleted template"] : ["", "Written by hand"]),
    industry: (r) => [r.industry ?? "", r.industry ?? "Unassigned"],
    channel: (r) => [r.channel, r.channel === "email" ? "Email" : r.channel === "whatsapp" ? "WhatsApp" : r.channel],
  };
  const groups = {} as Record<Group, GroupRow[]>;
  for (const g of GROUPS) {
    const map = new Map<string, { label: string; sent: number; bounced: number; first: Map<string, string> }>();
    for (const r of sentRows) {
      const [k, label] = keyOf[g](r);
      const e = map.get(k) ?? { label, sent: 0, bounced: 0, first: new Map() };
      e.sent++;
      e.bounced += r.bounced ? 1 : 0;
      const prev = e.first.get(r.lead_id);
      if (!prev || r.sent_at < prev) e.first.set(r.lead_id, r.sent_at);
      map.set(k, e);
    }
    groups[g] = [...map]
      .map(([key, e]) => {
        let replied = 0;
        let meetings = 0;
        for (const [lead, firstSent] of e.first) {
          const r = replies.get(lead);
          if (r && r.last_at >= firstSent) replied++;
          if (meetingLead(lead)) meetings++;
        }
        const reached = e.first.size;
        return {
          key,
          label: e.label,
          sent: e.sent,
          reached,
          replied,
          meetings,
          bounced: e.bounced,
          replyRate: ratio(replied, reached),
          meetingRate: ratio(meetings, reached),
          lowSample: reached < 10,
        };
      })
      .sort((a, b) => b.sent - a.sent || a.label.localeCompare(b.label));
  }

  const logSent = (db().prepare(`SELECT count(*) n FROM send_log WHERE action='sent' ${since ? "AND ts >= ?" : ""}`).get(...(since ? [since] : [])) as { n: number }).n;
  const reachedAll = new Set(sentRows.map((r) => r.lead_id));
  let repliedAll = 0;
  let meetingsAll = 0;
  for (const id of reachedAll) {
    if (replies.has(id)) repliedAll++;
    if (meetingLead(id)) meetingsAll++;
  }
  return {
    range,
    since,
    generatedAt: now.toISOString(),
    totals: {
      leads: leads.length,
      sent: sentRows.length,
      reached: reachedAll.size,
      replied: repliedAll,
      meetings: meetingsAll,
      lost: count.lost,
      won: count.won,
      bounced: sentRows.filter((r) => r.bounced).length,
    },
    funnel,
    groups,
    reconciliation: {
      messagesSent: sentRows.length,
      logSent,
      matches: sentRows.length === logSent,
      viaMock: sentRows.filter((r) => r.provider === "mock").length,
    },
  };
}

/** CSV cell: formulas are neutralised and separators quoted. */
export const cell = (v: string | number | null) => {
  const s = v === null ? "" : String(v);
  const guarded = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return /[",\n\r]/.test(guarded) ? '"' + guarded.replaceAll('"', '""') + '"' : guarded;
};
const pct = (v: number | null) => (v === null ? "" : (v * 100).toFixed(1));

export function analyticsCsv(a: Analytics, part: "funnel" | Group) {
  const rows: (string | number | null)[][] =
    part === "funnel"
      ? [["step", "leads", "percent_of_previous", "percent_of_leads"], ...a.funnel.map((f) => [f.label, f.count, pct(f.ofPrevious), pct(f.ofLeads)])]
      : [
          [part, "messages_sent", "leads_reached", "leads_replied", "reply_rate_percent", "leads_in_meeting", "meeting_rate_percent", "bounced"],
          ...a.groups[part].map((g) => [g.label, g.sent, g.reached, g.replied, pct(g.replyRate), g.meetings, pct(g.meetingRate), g.bounced]),
        ];
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
