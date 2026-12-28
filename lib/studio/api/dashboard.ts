import { db } from "../store";
import { workerStatus } from "../sequences/worker";
import { stages } from "../model";
import { dailyCap, getSettings, missingSettings, realEmail, sentToday as sentCounts } from "../messaging/settings";

const day = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export type QueueItem = {
  id: string;
  leadId: string;
  name: string;
  detail: string;
  due?: string;
};
export type QueueGroup = { items: QueueItem[]; total: number };

type Row = Record<string, string | number | null>;
const rows = (sql: string, ...args: (string | number)[]) =>
  db()
    .prepare(sql)
    .all(...args) as Row[];
const one = (sql: string, ...args: (string | number)[]) =>
  (db()
    .prepare(sql)
    .get(...args) as { n: number }).n;

/**
 * Today queue and cards for the dashboard. Reads the index and the P3+ tables only.
 * Groups whose source does not exist yet (messages before P3) are empty, not missing.
 */
export function dashboard(now = new Date(), limit = 8) {
  const t = iso(now.getTime());
  const stamp = now.toISOString();

  // sequence WhatsApp steps are listed as tasks (one click opens the message), so they are not counted twice
  const sendWhere = `m.status IN ('approved','scheduled') AND (m.scheduled_at IS NULL OR m.scheduled_at <= ?) AND NOT (m.sequence_id IS NOT NULL AND m.channel='whatsapp')`;
  const sendNow: QueueGroup = {
    total: one(`SELECT count(*) n FROM messages m WHERE ${sendWhere}`, stamp),
    items: rows(
      `SELECT m.id,m.lead_id,m.channel,m.scheduled_at,COALESCE(i.name,'Unknown lead') name
       FROM messages m LEFT JOIN leads_index i ON i.id=m.lead_id WHERE ${sendWhere}
       ORDER BY m.scheduled_at LIMIT ?`,
      stamp,
      limit,
    ).map((r) => ({
      id: String(r.id),
      leadId: String(r.lead_id),
      name: String(r.name),
      detail: `${r.channel} message ready to send`,
      due: r.scheduled_at ? String(r.scheduled_at).slice(0, 10) : undefined,
    })),
  };

  const draftWhere = "m.status = 'draft' AND m.kind != 'reply'";
  const approvals: QueueGroup = {
    total: one(`SELECT count(*) n FROM messages m WHERE ${draftWhere}`),
    items: rows(
      `SELECT m.id,m.lead_id,m.channel,m.subject,COALESCE(i.name,'Unknown lead') name
       FROM messages m LEFT JOIN leads_index i ON i.id=m.lead_id WHERE ${draftWhere}
       ORDER BY m.created_at DESC LIMIT ?`,
      limit,
    ).map((r) => ({
      id: String(r.id),
      leadId: String(r.lead_id),
      name: String(r.name),
      detail: `${r.channel} draft${r.subject ? " · " + String(r.subject).slice(0, 60) : ""}`,
    })),
  };

  const fuWhere = "next_action_at != '' AND next_action_at <= ? AND suppressed = 0";
  const followUps: QueueGroup = {
    total: one(`SELECT count(*) n FROM leads_index WHERE ${fuWhere}`, t),
    items: rows(
      `SELECT id,name,stage,next_action_at FROM leads_index WHERE ${fuWhere} ORDER BY next_action_at, id LIMIT ?`,
      t,
      limit,
    ).map((r) => ({
      id: String(r.id),
      leadId: String(r.id),
      name: String(r.name),
      detail: `${r.stage} · ${String(r.next_action_at) < t ? "overdue since " : "due "}${r.next_action_at}`,
      due: String(r.next_action_at),
    })),
  };

  // inbound replies are messages of kind "reply" stored as status "replied" until answered (P7 refines this)
  const replies: QueueGroup = {
    total: one(
      "SELECT count(*) n FROM messages WHERE kind='reply' AND status='replied'",
    ),
    items: rows(
      `SELECT m.id,m.lead_id,m.channel,m.body,m.classification,m.optout_flag,COALESCE(i.name,'Unknown lead') name
       FROM messages m LEFT JOIN leads_index i ON i.id=m.lead_id
       WHERE m.kind='reply' AND m.status='replied' ORDER BY m.created_at DESC LIMIT ?`,
      limit,
    ).map((r) => ({
      id: String(r.id),
      leadId: String(r.lead_id),
      name: String(r.name),
      detail: (r.optout_flag ? "Possible opt-out · " : r.classification && r.classification !== "other" ? String(r.classification).replace(/_/g, " ") + " · " : "") + (String(r.body).replace(/\s+/g, " ").slice(0, 90) || `${r.channel} reply`),
    })),
  };

  const demoWhere =
    "has_demo = 0 AND suppressed = 0 AND stage IN ('New','Qualified')";
  const demos: QueueGroup = {
    total: one(`SELECT count(*) n FROM leads_index WHERE ${demoWhere}`),
    items: rows(
      `SELECT id,name,score,stage FROM leads_index WHERE ${demoWhere} ORDER BY score DESC, id LIMIT ?`,
      limit,
    ).map((r) => ({
      id: String(r.id),
      leadId: String(r.id),
      name: String(r.name),
      detail: `${r.stage} · score ${r.score} · no website draft yet`,
    })),
  };

  const taskWhere = `t.done = 0 AND t.due_at IS NOT NULL AND t.due_at != '' AND t.due_at <= ? AND (t.id NOT LIKE 'seqmsg-%' OR EXISTS (SELECT 1 FROM messages sm WHERE 'seqmsg-' || sm.id = t.id AND sm.status IN ('draft','approved','scheduled')))`;
  const tasks: QueueGroup = {
    total: one(`SELECT count(*) n FROM tasks t WHERE ${taskWhere}`, t),
    items: rows(
      `SELECT t.id,t.lead_id,t.title,t.due_at,COALESCE(i.name,'Unknown lead') name
       FROM tasks t LEFT JOIN leads_index i ON i.id=t.lead_id WHERE ${taskWhere}
       ORDER BY t.due_at, t.rowid LIMIT ?`,
      t,
      limit,
    ).map((r) => ({
      id: String(r.id),
      leadId: String(r.lead_id),
      name: String(r.name),
      detail: String(r.title),
      due: String(r.due_at),
    })),
  };

  const byStage = new Map(
    rows("SELECT stage,count(*) n FROM leads_index GROUP BY stage").map((r) => [
      String(r.stage),
      Number(r.n),
    ]),
  );
  const funnel = stages.map((stage) => ({ stage, count: byStage.get(stage) ?? 0 }));
  const total = funnel.reduce((a, f) => a + f.count, 0);

  const settings = getSettings();
  const sentToday = sentCounts(now, settings);
  const rate = (days: number) => {
    const since = new Date(now.getTime() - days * day).toISOString();
    const sent = one(
      "SELECT count(*) n FROM messages WHERE kind != 'reply' AND status IN ('sent','replied') AND sent_at >= ?",
      since,
    );
    const replied = one(
      "SELECT count(*) n FROM messages WHERE kind != 'reply' AND status='replied' AND sent_at >= ?",
      since,
    );
    return { sent, replied, rate: sent ? replied / sent : null };
  };
  const count = (...s: string[]) => s.reduce((n, k) => n + (byStage.get(k) ?? 0), 0);

  const warnings: { id: string; level: "warn" | "info"; text: string; href?: string }[] = [];
  if (!settings.sender)
    warnings.push({
      id: "sender",
      level: "warn",
      text: "Sender identity is not set. Add it in Settings before any message can be sent.",
      href: "/studio/settings",
    });
  else if (missingSettings("email", settings).length)
    warnings.push({
      id: "settings",
      level: "warn",
      text: `Email sending is blocked until you add your ${missingSettings("email", settings).join(" and ")} in Settings.`,
      href: "/studio/settings",
    });
  if (realEmail(settings)) {
    warnings.push({
      id: "live",
      level: "warn",
      text: `Email is in live mode through ${settings.emailProvider === "resend" ? "Resend" : "SMTP"}: approved emails are delivered to real people.`,
      href: "/studio/settings",
    });
  } else
    warnings.push({
      id: "mock",
      level: "info",
      text: "Provider is in mock mode: messages are written to a local test outbox and nothing is delivered to anyone.",
      href: "/studio/settings",
    });
  const expiring = rows(
    "SELECT id,name FROM leads_index WHERE share_expires > ? AND share_expires <= ? ORDER BY share_expires LIMIT 3",
    now.getTime(),
    now.getTime() + 3 * day,
  );
  const expiringTotal = one(
    "SELECT count(*) n FROM leads_index WHERE share_expires > ? AND share_expires <= ?",
    now.getTime(),
    now.getTime() + 3 * day,
  );
  if (expiringTotal)
    warnings.push({
      id: "expiring",
      level: "warn",
      text: `${expiringTotal} pitch ${expiringTotal === 1 ? "link expires" : "links expire"} within 3 days: ${expiring.map((r) => r.name).join(", ")}${expiringTotal > 3 ? "…" : ""}`,
      href: expiring.length === 1 ? "/studio/leads/" + expiring[0].id : "/studio/leads",
    });
  const waiting = one("SELECT count(*) n FROM lead_sequences WHERE status='active' AND approved_at IS NULL");
  if (waiting)
    warnings.push({
      id: "sequence-approval",
      level: "info",
      text: `${waiting} ${waiting === 1 ? "lead is" : "leads are"} waiting in a sequence for your approval. Nothing is scheduled until you approve the batch.`,
      href: "/studio/sequences",
    });
  const running = one("SELECT count(*) n FROM lead_sequences WHERE status='active' AND approved_at IS NOT NULL");
  const worker = workerStatus(now);
  if (worker.paused)
    warnings.push({
      id: "worker-paused",
      level: "warn",
      text: "Automatic sending is paused. Sequence steps and scheduled emails wait until you resume it.",
      href: "/studio/sequences",
    });
  else if (!worker.running && (running || one("SELECT count(*) n FROM messages WHERE status='scheduled' AND channel='email'")))
    warnings.push({
      id: "worker-stopped",
      level: "warn",
      text: "The sequence worker is not running (npm run studio:worker), so scheduled steps are not being processed.",
      href: "/studio/sequences",
    });
  const bounces = one(
    "SELECT count(*) n FROM send_log WHERE action='bounced' AND ts >= ?",
    new Date(now.getTime() - day).toISOString(),
  );
  if (bounces >= 3)
    warnings.push({
      id: "bounce",
      level: "warn",
      text: `${bounces} bounces in the last 24 hours. Pause sending and check the addresses.`,
    });

  return {
    today: t,
    queue: { approvals, sendNow, followUps, replies, demos, tasks },
    cards: {
      total,
      funnel,
      sentToday,
      /** daily cap per channel from Settings */
      caps: {
        email: dailyCap("email", settings),
        whatsapp: dailyCap("whatsapp", settings),
      } as Record<"email" | "whatsapp", number | null>,
      reply7: rate(7),
      reply30: rate(30),
      meetings: count("Meeting"),
      proposals: count("Proposal"),
      won: count("Won", "Delivered"),
    },
    warnings,
  };
}
