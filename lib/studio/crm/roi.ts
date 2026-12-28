import { db } from "../store";
import { stages } from "../model";
import { parseRange, rangeStart, type Range } from "../analytics/metrics";

/**
 * Lead source ROI: for every source, industry, city, template and sequence — leads, reached, replies, meetings,
 * wins and won revenue. Only recorded facts: a reply is a real inbound message (auto-replies excluded), a meeting
 * is a logged meeting, a meeting outcome on a reply or a stage of Meeting or later, a win is stage Won/Delivered,
 * revenue is the accepted offer price of won leads (collected = those marked paid). Rates are null when nothing was
 * reached, never 0 %.
 */
export const ROI_GROUPS = ["source", "industry", "city", "template", "sequence"] as const;
export type RoiGroup = (typeof ROI_GROUPS)[number];
export type RoiRow = {
  key: string;
  label: string;
  leads: number;
  reached: number;
  replies: number;
  meetings: number;
  wins: number;
  revenue: number;
  collected: number;
  replyRate: number | null;
  winRate: number | null;
  lowSample: boolean;
};
export type Roi = { range: Range; generatedAt: string; totals: Omit<RoiRow, "key" | "label" | "replyRate" | "winRate" | "lowSample">; groups: Record<RoiGroup, RoiRow[]> };

const rank = (s: string) => stages.indexOf(s as (typeof stages)[number]);
const ratio = (a: number, b: number) => (b ? a / b : null);

type Flags = { reached: boolean; reply: boolean; meeting: boolean; win: boolean; revenue: number; collected: number };

export function roi(rangeIn: unknown = "all", now = new Date()): Roi {
  const range = parseRange(rangeIn === undefined ? "all" : rangeIn);
  const since = rangeStart(range, now);
  const d = db();
  const leads = d
    .prepare(`SELECT id,stage,source,industry,city,sent FROM leads_index ${since ? "WHERE created >= ?" : ""}`)
    .all(...(since ? [since] : [])) as { id: string; stage: string; source: string; industry: string; city: string; sent: number }[];

  const ids = (sql: string) => new Set((d.prepare(sql).all() as { lead_id: string }[]).map((r) => r.lead_id));
  const replied = ids("SELECT DISTINCT lead_id FROM messages WHERE kind='reply' AND COALESCE(classification,'')!='out_of_office'");
  const meetingReply = ids("SELECT DISTINCT lead_id FROM messages WHERE kind='reply' AND outcome='meeting'");
  const meetingLog = ids("SELECT DISTINCT lead_id FROM interactions WHERE kind='meeting' AND outcome IN ('held','scheduled')");
  const sentTo = ids("SELECT DISTINCT lead_id FROM messages WHERE kind!='reply' AND status IN ('sent','replied','answered') AND sent_at IS NOT NULL");

  // price of the accepted offer of won leads: only these few bodies are decoded
  const price = new Map<string, { revenue: number; paid: boolean }>();
  for (const l of leads)
    if (l.stage === "Won" || l.stage === "Delivered") {
      const row = d.prepare("SELECT body FROM leads WHERE id=?").get(l.id) as { body: string } | undefined;
      if (!row) continue;
      const b = JSON.parse(row.body) as { share?: { offer?: { price?: number } }; paid?: boolean };
      price.set(l.id, { revenue: Number(b.share?.offer?.price) || 0, paid: !!b.paid });
    }

  const flags = new Map<string, Flags>();
  for (const l of leads) {
    const win = l.stage === "Won" || l.stage === "Delivered";
    const live = l.stage !== "Lost" && rank(l.stage) >= 0;
    const p = price.get(l.id);
    flags.set(l.id, {
      reached: sentTo.has(l.id) || l.sent > 0 || replied.has(l.id) || (live && rank(l.stage) >= rank("Contacted")),
      reply: replied.has(l.id),
      meeting: meetingReply.has(l.id) || meetingLog.has(l.id) || (live && rank(l.stage) >= rank("Meeting")),
      win,
      revenue: p?.revenue ?? 0,
      collected: p?.paid ? p.revenue : 0,
    });
  }

  const empty = (key: string, label: string): RoiRow => ({
    key, label, leads: 0, reached: 0, replies: 0, meetings: 0, wins: 0, revenue: 0, collected: 0, replyRate: null, winRate: null, lowSample: true,
  });
  const add = (r: RoiRow, f: Flags) => {
    r.leads++;
    if (f.reached) r.reached++;
    if (f.reply) r.replies++;
    if (f.meeting) r.meetings++;
    if (f.win) r.wins++;
    r.revenue += f.revenue;
    r.collected += f.collected;
  };
  const finish = (r: RoiRow) => ({ ...r, replyRate: ratio(r.replies, r.reached), winRate: ratio(r.wins, r.leads), lowSample: r.reached < 10 });
  const rows = (m: Map<string, RoiRow>) =>
    [...m.values()].map(finish).sort((a, b) => b.revenue - a.revenue || b.wins - a.wins || b.leads - a.leads || a.label.localeCompare(b.label));

  const groups = {} as Record<RoiGroup, RoiRow[]>;
  for (const g of ["source", "industry", "city"] as const) {
    const m = new Map<string, RoiRow>();
    for (const l of leads) {
      const key = l[g] || "";
      const r = m.get(key) ?? empty(key, key || "Unassigned");
      add(r, flags.get(l.id)!);
      m.set(key, r);
    }
    groups[g] = rows(m);
  }
  // template and sequence: the leads each one reached, counted once per lead
  const names = (sql: string) => new Map((d.prepare(sql).all() as { id: string; name: string }[]).map((r) => [r.id, r.name]));
  const tplName = names("SELECT id,name FROM templates");
  const seqName = names("SELECT id,name FROM sequences");
  const pairs = d
    .prepare("SELECT DISTINCT lead_id,template_id,sequence_id FROM messages WHERE kind!='reply' AND status IN ('sent','replied','answered') AND sent_at IS NOT NULL")
    .all() as { lead_id: string; template_id: string | null; sequence_id: string | null }[];
  for (const g of ["template", "sequence"] as const) {
    const m = new Map<string, RoiRow>();
    const seen = new Set<string>();
    for (const p of pairs) {
      const f = flags.get(p.lead_id);
      if (!f) continue; // outside the range
      const key = (g === "template" ? p.template_id : p.sequence_id) ?? "";
      const tag = key + "|" + p.lead_id;
      if (seen.has(tag)) continue;
      seen.add(tag);
      const label = key ? ((g === "template" ? tplName : seqName).get(key) ?? "Deleted " + g) : g === "template" ? "Written by hand" : "Not in a sequence";
      const r = m.get(key) ?? empty(key, label);
      add(r, { ...f, reached: true });
      m.set(key, r);
    }
    groups[g] = rows(m);
  }
  const totals = empty("", "");
  for (const f of flags.values()) add(totals, f);
  const { key: _k, label: _l, replyRate: _a, winRate: _b, lowSample: _c, ...t } = totals;
  void [_k, _l, _a, _b, _c];
  return { range, generatedAt: now.toISOString(), totals: t, groups };
}

const cell = (v: string | number | null) => {
  const s = v === null ? "" : String(v);
  const guarded = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return /[",\n\r]/.test(guarded) ? '"' + guarded.replaceAll('"', '""') + '"' : guarded;
};
export function roiCsv(r: Roi, group: RoiGroup) {
  const pct = (v: number | null) => (v === null ? "" : (v * 100).toFixed(1));
  const head = [group, "leads", "reached", "replies", "reply_rate_percent", "meetings", "wins", "win_rate_percent", "revenue", "collected"];
  const body = r.groups[group].map((g) => [g.label, g.leads, g.reached, g.replies, pct(g.replyRate), g.meetings, g.wins, pct(g.winRate), g.revenue, g.collected]);
  return [head, ...body].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
