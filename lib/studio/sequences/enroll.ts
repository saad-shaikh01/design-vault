import { db, get, transaction } from "../store";
import type { Lead } from "../model";
import { recipientProblem } from "../messaging/messages";
import { suppressedBy } from "../messaging/suppression";
import { activity, logSend } from "../messaging/log";
import { dailyCap, getSettings, sentToday, type Channel } from "../messaging/settings";
import { getSequence, getSteps } from "./model";
import { OPEN_STAGES, stopLeadSequences } from "./stop";

/** Why a lead must not be in a sequence right now, or "" when it may be. */
export function stopReasonFor(l: Lead) {
  if (suppressedBy(l)) return "suppressed";
  if (l.blocked) return "marked do not contact";
  if (!OPEN_STAGES.includes(l.stage)) return `stage is ${l.stage}`;
  return "";
}
/** True when the lead (or the business) wrote back since `since`. Opt-outs are handled by suppression. */
export function hasReplied(leadId: string, since: string) {
  return !!db()
    .prepare(
      "SELECT 1 FROM messages WHERE lead_id=? AND (kind='reply' OR status='replied') AND created_at >= ? LIMIT 1",
    )
    .get(leadId, since);
}

export type EnrollResult = { changed: number; skipped: number; reasons: Record<string, number> };

/**
 * Adds leads to a sequence, waiting for approval. Nothing is scheduled or sent until the owner approves the batch.
 * A lead can run a given sequence only once.
 */
export function enroll(sequenceId: string, leadIds: string[], now = new Date()): EnrollResult {
  const seq = getSequence(sequenceId);
  if (!seq.active) throw Error("Turn the sequence on before adding leads");
  const out: EnrollResult = { changed: 0, skipped: 0, reasons: {} };
  const why = (r: string) => {
    out.skipped++;
    out.reasons[r] = (out.reasons[r] ?? 0) + 1;
  };
  const exists = db().prepare("SELECT 1 FROM lead_sequences WHERE lead_id=? AND sequence_id=?");
  const running = db().prepare("SELECT 1 FROM lead_sequences WHERE lead_id=? AND status='active' AND sequence_id!=?");
  const ins = db().prepare(
    "INSERT INTO lead_sequences(lead_id,sequence_id,step,started_at,status,updated_at) VALUES(?,?,0,?,'active',?)",
  );
  const channels = [...new Set(seq.steps.map((s) => s.channel))] as Channel[];
  transaction(() => {
    for (const id of new Set(leadIds)) {
      let l: Lead;
      try {
        l = get(id);
      } catch {
        why("lead not found");
        continue;
      }
      const stop = stopReasonFor(l);
      if (stop) why(stop);
      else if (exists.get(id, sequenceId)) why("already in or finished with this sequence");
      else if (running.get(id, sequenceId)) why("already in another sequence");
      else if (hasReplied(id, "")) why("already replied");
      else if (channels.every((c) => recipientProblem(l, c))) why(recipientProblem(l, channels[0]) || "no contact");
      else {
        ins.run(id, sequenceId, now.toISOString(), now.toISOString());
        logSend("sequence_enroll", `${seq.name} · waiting for approval`, { leadId: id }, now);
        activity(id, "sequence", `Added to sequence “${seq.name}” (waiting for approval)`, now);
        out.changed++;
      }
    }
  });
  return out;
}

export type PendingRow = {
  leadId: string;
  name: string;
  channels: string[];
  problem: string;
};
/** What approving the waiting batch would do: recipients and today's caps. Read only. */
export function approvalPlan(sequenceId: string, now = new Date()) {
  const seq = getSequence(sequenceId);
  const s = getSettings();
  const used = sentToday(now, s);
  const rows = db()
    .prepare("SELECT lead_id FROM lead_sequences WHERE sequence_id=? AND status='active' AND approved_at IS NULL ORDER BY started_at,lead_id")
    .all(sequenceId) as { lead_id: string }[];
  const items: PendingRow[] = rows.map((r) => {
    try {
      const l = get(r.lead_id);
      const problem = stopReasonFor(l);
      return {
        leadId: l.id,
        name: l.profile.name,
        channels: seq.steps.map((st) => st.channel),
        problem,
      };
    } catch {
      return { leadId: r.lead_id, name: "Deleted lead", channels: [], problem: "lead deleted" };
    }
  });
  const dayZero = seq.steps.filter((x) => x.delay_days === 0);
  const eligible = items.filter((i) => !i.problem).length;
  return {
    sequence: { id: seq.id, name: seq.name },
    items,
    eligible,
    steps: seq.steps.map((st) => ({ day: st.delay_days, channel: st.channel })),
    caps: (["email", "whatsapp"] as Channel[]).map((c) => ({
      channel: c,
      cap: dailyCap(c, s, now),
      used: used[c],
      queued: dayZero.filter((x) => x.channel === c).length * eligible,
    })),
  };
}

/**
 * The owner approves the waiting batch: the clock starts now. This is the only approval the sequence needs;
 * the worker then schedules and sends each step. Leads that became ineligible are stopped instead.
 */
export function approveBatch(sequenceId: string, now = new Date(), leadIds?: string[]) {
  const seq = getSequence(sequenceId);
  if (!seq.active) throw Error("The sequence is switched off");
  if (!getSteps(sequenceId).length) throw Error("The sequence has no steps");
  const plan = approvalPlan(sequenceId, now);
  let approved = 0;
  let stopped = 0;
  transaction(() => {
    for (const i of plan.items) {
      if (leadIds && !leadIds.includes(i.leadId)) continue;
      if (i.problem) {
        stopLeadSequences(i.leadId, i.problem, now, sequenceId);
        stopped++;
        continue;
      }
      db()
        .prepare("UPDATE lead_sequences SET approved_at=?,updated_at=? WHERE lead_id=? AND sequence_id=? AND status='active' AND approved_at IS NULL")
        .run(now.toISOString(), now.toISOString(), i.leadId, sequenceId);
      logSend("sequence_approve", `${seq.name} · approved by owner`, { leadId: i.leadId }, now);
      activity(i.leadId, "sequence", `Sequence “${seq.name}” approved: it starts now`, now);
      approved++;
    }
  });
  return { approved, stopped };
}

export type EnrollmentRow = {
  lead_id: string;
  name: string;
  status: string;
  step: number;
  steps: number;
  started_at: string;
  approved_at: string | null;
  stop_reason: string;
  waiting: boolean;
  next_day: number | null;
};
export function listEnrollments(sequenceId: string, page = 1, size = 25, status = "") {
  const where = ["ls.sequence_id=?"];
  const args: (string | number)[] = [sequenceId];
  if (status === "waiting") where.push("ls.status='active' AND ls.approved_at IS NULL");
  else if (status === "active") where.push("ls.status='active' AND ls.approved_at IS NOT NULL");
  else if (status === "completed" || status === "stopped") {
    where.push("ls.status=?");
    args.push(status);
  }
  const w = where.join(" AND ");
  const total = (db().prepare(`SELECT count(*) n FROM lead_sequences ls WHERE ${w}`).get(...args) as { n: number }).n;
  const steps = getSteps(sequenceId);
  const rows = db()
    .prepare(
      `SELECT ls.lead_id,COALESCE(i.name,'Deleted lead') name,ls.status,ls.step,ls.started_at,ls.approved_at,ls.stop_reason
       FROM lead_sequences ls LEFT JOIN leads_index i ON i.id=ls.lead_id WHERE ${w}
       ORDER BY ls.started_at DESC, ls.lead_id LIMIT ? OFFSET ?`,
    )
    .all(...args, Math.min(100, size), (Math.max(1, page) - 1) * Math.min(100, size)) as Omit<EnrollmentRow, "steps" | "waiting" | "next_day">[];
  return {
    total,
    page,
    size,
    rows: rows.map((r) => ({
      ...r,
      steps: steps.length,
      waiting: r.status === "active" && !r.approved_at,
      next_day: r.status === "active" && steps[r.step] ? steps[r.step].delay_days : null,
    })) as EnrollmentRow[],
  };
}
