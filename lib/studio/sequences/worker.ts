import { randomUUID } from "node:crypto";
import { db, get, transaction } from "../store";
import type { Lead } from "../model";
import { createDraft } from "../messaging/messages";
import { dispatch, type GuardCode } from "../messaging/dispatch";
import { activity, logSend } from "../messaging/log";
import { getSettings, zoned } from "../messaging/settings";
import { getSteps, type Step } from "./model";
import { hasReplied, stopReasonFor } from "./enroll";
import { stopLeadSequences } from "./stop";

/**
 * The sequence worker. `tick` is one pass and is what the loop in scripts/studio/worker.ts calls every 60 s.
 * Safety rules, all enforced here rather than in the caller:
 *  - one tick at a time (lease in `worker_lock`), the global pause switch is read before every send;
 *  - it only touches enrollments the owner approved, and only e-mail messages in status `scheduled`;
 *    WhatsApp is never sent by the worker, it becomes an approved message plus a Today task;
 *  - every send goes through `dispatch`, so suppression, link expiry, caps, window and settings still apply;
 *  - a step becomes exactly one message (unique index + one transaction), and a message left in `sending`
 *    by a crash is marked failed, never retried automatically.
 */
const LOCK = "sequence-worker";
const LEASE_MS = 2 * 60_000;
const STUCK_MS = 10 * 60_000;
const BATCH = 10;
export const HEARTBEAT_FRESH_MS = 3 * 60_000;

const getSetting = (name: string) =>
  (db().prepare("SELECT value FROM studio_settings WHERE name=?").get(name) as { value: string } | undefined)?.value;
const setSetting = (name: string, value: string) =>
  db()
    .prepare("INSERT INTO studio_settings(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value")
    .run(name, value);

export const isPaused = () => getSetting("worker_paused") === "1";
export function setPaused(paused: boolean, now = new Date()) {
  setSetting("worker_paused", paused ? "1" : "0");
  logSend(paused ? "worker_pause" : "worker_resume", paused ? "Automatic sending paused by owner" : "Automatic sending resumed by owner", {}, now);
}

export type TickResult = {
  skipped?: "paused" | "locked";
  scheduled: number;
  tasks: number;
  stepsSkipped: number;
  stopped: number;
  completed: number;
  sent: number;
  held: number;
  interrupted: number;
};
const blank = (): TickResult => ({ scheduled: 0, tasks: 0, stepsSkipped: 0, stopped: 0, completed: 0, sent: 0, held: 0, interrupted: 0 });

export function workerStatus(now = new Date()) {
  const beat = getSetting("worker_heartbeat") ?? "";
  const age = beat ? now.getTime() - Date.parse(beat) : Infinity;
  let last: TickResult | null = null;
  try {
    last = JSON.parse(getSetting("worker_last") ?? "null");
  } catch {
    last = null;
  }
  return {
    paused: isPaused(),
    running: age < HEARTBEAT_FRESH_MS,
    heartbeat: beat || null,
    last,
    autoSend: process.env.STUDIO_WORKER_SEND !== "0",
  };
}

/** Lease so that only one tick (or process) works at a time; an expired lease is taken over after a crash. */
export function acquire(holder: string, now: Date) {
  return !!db()
    .prepare(
      "INSERT INTO worker_lock(name,holder,expires_at) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET holder=excluded.holder,expires_at=excluded.expires_at WHERE worker_lock.expires_at < ? OR worker_lock.holder=excluded.holder",
    )
    .run(LOCK, holder, new Date(now.getTime() + LEASE_MS).toISOString(), now.toISOString()).changes;
}
const renew = (holder: string, now: Date) =>
  db().prepare("UPDATE worker_lock SET expires_at=? WHERE name=? AND holder=?").run(new Date(now.getTime() + LEASE_MS).toISOString(), LOCK, holder);
export const release = (holder: string) => db().prepare("DELETE FROM worker_lock WHERE name=? AND holder=?").run(LOCK, holder);

const weekday = (date: string) => new Date(date + "T00:00:00Z").getUTCDay();
/** When a step is due: approval time plus its day, moved off Saturday and Sunday when the sequence skips weekends. */
export function dueAt(approvedAt: string, delayDays: number, skipWeekends: boolean, timeZone: string) {
  let t = Date.parse(approvedAt) + delayDays * 86400000;
  if (skipWeekends) for (let i = 0; i < 3 && [0, 6].includes(weekday(zoned(new Date(t), timeZone).date)); i++) t += 86400000;
  return new Date(t);
}

type Enrollment = {
  lead_id: string;
  sequence_id: string;
  step: number;
  started_at: string;
  approved_at: string;
  name: string;
  skip_weekends: number;
};

function skipStep(e: Enrollment, step: Step, reason: string, now: Date) {
  db()
    .prepare("UPDATE lead_sequences SET step=step+1,updated_at=? WHERE lead_id=? AND sequence_id=? AND step=? AND status='active'")
    .run(now.toISOString(), e.lead_id, e.sequence_id, e.step);
  logSend("sequence_skip", `${e.name} · step ${e.step + 1} (${step.channel}) skipped: ${reason}`, { leadId: e.lead_id, channel: step.channel }, now);
  activity(e.lead_id, "sequence", `Step ${e.step + 1} skipped · ${reason}`, now);
}

/** One enrollment: stop conditions first, then every step that has become due. Returns after at most one message per step. */
function advance(e: Enrollment, steps: Step[], origin: string, s: ReturnType<typeof getSettings>, now: Date, r: TickResult) {
  let l: Lead;
  try {
    l = get(e.lead_id);
  } catch {
    stopLeadSequences(e.lead_id, "lead deleted", now, e.sequence_id);
    r.stopped++;
    return;
  }
  const bad = stopReasonFor(l);
  if (bad) {
    stopLeadSequences(e.lead_id, bad, now, e.sequence_id);
    r.stopped++;
    return;
  }
  const replied = hasReplied(e.lead_id, e.started_at);
  if (replied && !steps.slice(e.step).some((x) => x.condition === "always")) {
    stopLeadSequences(e.lead_id, "replied", now, e.sequence_id);
    r.stopped++;
    return;
  }
  let at = e.step;
  while (at < steps.length) {
    const step = steps[at];
    const due = dueAt(e.approved_at, step.delay_days, !!e.skip_weekends, s.timezone);
    if (due > now) return;
    const here = { ...e, step: at };
    if (replied && step.condition === "no_reply") {
      skipStep(here, step, "they replied", now);
      r.stepsSkipped++;
      at++;
      continue;
    }
    try {
      transaction(() => {
        const m = createDraft(
          { leadId: e.lead_id, channel: step.channel, templateId: step.template_id, sequenceId: e.sequence_id, step: at },
          { origin, now },
        );
        const email = step.channel === "email";
        // the owner approved the batch, so the worker moves the draft on: email is scheduled, WhatsApp waits for the owner
        db()
          .prepare("UPDATE messages SET status=?,scheduled_at=? WHERE id=? AND status='draft'")
          .run(email ? "scheduled" : "approved", email ? due.toISOString() : null, m.id);
        logSend(email ? "schedule" : "approve", `Sequence step ${at + 1} · ${email ? "scheduled for " + due.toISOString() : "ready for the owner"}`, { leadId: e.lead_id, messageId: m.id, channel: step.channel }, now);
        if (!email)
          db()
            .prepare("INSERT OR IGNORE INTO tasks(id,lead_id,due_at,title,done) VALUES(?,?,?,?,0)")
            .run("seqmsg-" + m.id, e.lead_id, due.toISOString().slice(0, 10), `Send WhatsApp step ${at + 1} of “${e.name}” (opens in WhatsApp)`);
        const moved = db()
          .prepare("UPDATE lead_sequences SET step=step+1,updated_at=? WHERE lead_id=? AND sequence_id=? AND step=? AND status='active'")
          .run(now.toISOString(), e.lead_id, e.sequence_id, at);
        if (!moved.changes) throw Error("Sequence changed");
        r[email ? "scheduled" : "tasks"]++;
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : "could not create the message";
      if (reason === "Sequence changed") return;
      skipStep(here, step, reason, now);
      r.stepsSkipped++;
    }
    at++;
  }
  db()
    .prepare("UPDATE lead_sequences SET status='completed',updated_at=? WHERE lead_id=? AND sequence_id=? AND status='active' AND step>=?")
    .run(now.toISOString(), e.lead_id, e.sequence_id, steps.length);
  if (at >= steps.length) {
    logSend("sequence_complete", e.name, { leadId: e.lead_id }, now);
    r.completed++;
  }
}

/** A message stuck in `sending` means the process died after the claim. It is never retried: the provider may have sent it. */
function recoverStuck(now: Date, r: TickResult) {
  const rows = db()
    .prepare("SELECT id,lead_id,channel FROM messages WHERE status='sending' AND COALESCE(claimed_at,created_at) < ?")
    .all(new Date(now.getTime() - STUCK_MS).toISOString()) as { id: string; lead_id: string; channel: string }[];
  for (const m of rows) {
    const msg = "Interrupted while sending. Check your provider before retrying; Studio did not send it again.";
    db().prepare("UPDATE messages SET status='failed',error=? WHERE id=? AND status='sending'").run(msg, m.id);
    logSend("interrupted", msg, { leadId: m.lead_id, messageId: m.id, channel: m.channel }, now);
    r.interrupted++;
  }
}

const WAIT_FOR_NEXT_TICK: (GuardCode | "adapter_error")[] = ["capped", "outside_window", "quiet_hours", "settings_incomplete", "too_soon", "domain_capped"];

async function sendDue(origin: string, holder: string, now: Date, r: TickResult) {
  const rows = db()
    .prepare(
      "SELECT id,lead_id,sequence_id,step FROM messages WHERE status='scheduled' AND channel='email' AND scheduled_at IS NOT NULL AND scheduled_at <= ? ORDER BY scheduled_at,created_at LIMIT ?",
    )
    .all(now.toISOString(), BATCH) as { id: string; lead_id: string; sequence_id: string | null; step: number | null }[];
  for (const m of rows) {
    // the pause switch is honoured before every single message
    if (isPaused()) return;
    renew(holder, now);
    if (m.sequence_id) {
      const e = db()
        .prepare("SELECT status FROM lead_sequences WHERE lead_id=? AND sequence_id=?")
        .get(m.lead_id, m.sequence_id) as { status: string } | undefined;
      let bad = e && e.status !== "stopped" ? "" : "sequence is not running";
      if (!bad)
        try {
          const l = get(m.lead_id);
          bad = stopReasonFor(l);
          const steps = getSteps(m.sequence_id);
          const since = db().prepare("SELECT started_at FROM lead_sequences WHERE lead_id=? AND sequence_id=?").get(m.lead_id, m.sequence_id) as { started_at: string };
          if (!bad && hasReplied(m.lead_id, since.started_at) && steps[m.step ?? 0]?.condition !== "always") bad = "replied";
        } catch {
          bad = "lead deleted";
        }
      if (bad) {
        stopLeadSequences(m.lead_id, bad, now, m.sequence_id);
        db().prepare("UPDATE messages SET status='cancelled',scheduled_at=NULL,error=? WHERE id=? AND status IN ('scheduled','approved')").run("Sequence stopped: " + bad, m.id);
        r.stopped++;
        continue;
      }
    }
    const res = await dispatch(m.id, { origin, now });
    if (res.ok) r.sent++;
    else if (res.retryable || WAIT_FOR_NEXT_TICK.includes(res.code)) {
      r.held++;
      // these guards apply to every email, so trying the rest of the batch would only repeat them
      if (WAIT_FOR_NEXT_TICK.includes(res.code)) return;
    }
  }
}

/** Marks tasks done whose WhatsApp message is no longer waiting (sent, cancelled or failed). */
function closeTasks() {
  db().prepare(
    "UPDATE tasks SET done=1 WHERE done=0 AND id LIKE 'seqmsg-%' AND NOT EXISTS (SELECT 1 FROM messages m WHERE 'seqmsg-'||m.id=tasks.id AND m.status IN ('draft','approved','scheduled'))",
  ).run();
}

export async function tick(opts: { now?: Date; origin?: string; send?: boolean; holder?: string } = {}): Promise<TickResult> {
  const now = opts.now ?? new Date();
  const holder = opts.holder ?? randomUUID();
  const origin = opts.origin ?? process.env.STUDIO_ORIGIN ?? "http://localhost:3000";
  const r = blank();
  setSetting("worker_heartbeat", now.toISOString());
  if (isPaused()) return { ...r, skipped: "paused" };
  if (!acquire(holder, now)) return { ...r, skipped: "locked" };
  try {
    recoverStuck(now, r);
    const s = getSettings();
    const rows = db()
      .prepare(
        `SELECT ls.lead_id,ls.sequence_id,ls.step,ls.started_at,ls.approved_at,s.name,s.skip_weekends
         FROM lead_sequences ls JOIN sequences s ON s.id=ls.sequence_id
         WHERE ls.status='active' AND ls.approved_at IS NOT NULL AND s.active=1 ORDER BY ls.approved_at,ls.lead_id`,
      )
      .all() as Enrollment[];
    const cache = new Map<string, Step[]>();
    for (const e of rows) {
      if (isPaused()) break;
      renew(holder, now);
      if (!cache.has(e.sequence_id)) cache.set(e.sequence_id, getSteps(e.sequence_id));
      advance(e, cache.get(e.sequence_id)!, origin, s, now, r);
    }
    closeTasks();
    if (opts.send !== false && process.env.STUDIO_WORKER_SEND !== "0") await sendDue(origin, holder, now, r);
    closeTasks();
    setSetting("worker_last", JSON.stringify({ ...r, at: now.toISOString() }));
    return r;
  } finally {
    release(holder);
  }
}
