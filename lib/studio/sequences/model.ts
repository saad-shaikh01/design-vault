import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, transaction } from "../store";
import { getTemplate } from "../messaging/templates";

export type Step = {
  id: string;
  sequence_id: string;
  position: number;
  channel: "email" | "whatsapp";
  /** Days after the owner approved the batch. Day 0 is due at approval. */
  delay_days: number;
  template_id: string;
  /** no_reply: skipped once the lead replied. always: still runs after a reply (never after an opt-out). */
  condition: "no_reply" | "always";
};
export type Sequence = {
  id: string;
  name: string;
  active: boolean;
  skipWeekends: boolean;
  steps: Step[];
};
export type EnrollmentCounts = { pending: number; active: number; completed: number; stopped: number };

const stepInput = z.object({
  channel: z.enum(["email", "whatsapp"]),
  delay_days: z.coerce.number().int().min(0).max(90),
  template_id: z.string().min(1, "Choose a template for every step").max(80),
  condition: z.enum(["no_reply", "always"]).default("no_reply"),
});
export const sequenceInput = z.object({
  id: z.string().min(1).max(80).optional(),
  name: z.string().trim().min(1, "Give the sequence a name").max(80),
  active: z.boolean().default(true),
  skipWeekends: z.boolean().default(false),
  steps: z.array(stepInput).min(1, "Add at least one step").max(12),
});

export const getSteps = (id: string) =>
  db()
    .prepare(
      "SELECT id,sequence_id,position,channel,delay_days,template_id,condition FROM sequence_steps WHERE sequence_id=? ORDER BY position",
    )
    .all(id) as Step[];

type Row = { id: string; name: string; active: number; skip_weekends: number };
const toSequence = (r: Row): Sequence => ({
  id: r.id,
  name: r.name,
  active: !!r.active,
  skipWeekends: !!r.skip_weekends,
  steps: getSteps(r.id),
});
export function getSequence(id: string) {
  const r = db().prepare("SELECT id,name,active,skip_weekends FROM sequences WHERE id=?").get(id) as Row | undefined;
  if (!r) throw Error("Sequence not found");
  return toSequence(r);
}
export const listSequences = () =>
  (db().prepare("SELECT id,name,active,skip_weekends FROM sequences ORDER BY created_at,name").all() as Row[]).map(toSequence);

export function counts(sequenceId: string): EnrollmentCounts {
  const out = { pending: 0, active: 0, completed: 0, stopped: 0 };
  const rows = db()
    .prepare(
      "SELECT status,approved_at IS NULL pending,count(*) n FROM lead_sequences WHERE sequence_id=? GROUP BY status,pending",
    )
    .all(sequenceId) as { status: keyof typeof out; pending: number; n: number }[];
  for (const r of rows) {
    if (r.status === "active") out[r.pending ? "pending" : "active"] += r.n;
    else if (r.status in out) out[r.status] += r.n;
  }
  return out;
}

/** Throws a readable error for a step whose template is missing, off or for another channel. */
function checkSteps(steps: z.infer<typeof stepInput>[]) {
  let last = 0;
  steps.forEach((s, i) => {
    const t = getTemplate(s.template_id);
    if (t.channel !== s.channel) throw Error(`Step ${i + 1}: “${t.name}” is a ${t.channel} template`);
    if (!t.active) throw Error(`Step ${i + 1}: the template “${t.name}” is switched off`);
    if (s.delay_days < last) throw Error(`Step ${i + 1}: days must not go backwards (day ${s.delay_days} is before day ${last})`);
    last = s.delay_days;
  });
}

export function saveSequence(input: unknown, now = new Date()) {
  const v = sequenceInput.parse(input);
  checkSteps(v.steps);
  return transaction(() => {
    const d = db();
    const id = v.id ?? randomUUID();
    const exists = v.id ? d.prepare("SELECT 1 FROM sequences WHERE id=?").get(id) : undefined;
    if (v.id && !exists) throw Error("Sequence not found");
    if (exists) {
      const before = getSteps(id);
      const same =
        before.length === v.steps.length &&
        before.every((b, i) => {
          const s = v.steps[i];
          return b.channel === s.channel && b.delay_days === s.delay_days && b.template_id === s.template_id && b.condition === s.condition;
        });
      const c = counts(id);
      if (!same && c.pending + c.active > 0)
        throw Error(
          `${c.pending + c.active} lead(s) are in this sequence. Stop them or let them finish before changing the steps; the name and switches can still be changed.`,
        );
      d.prepare("UPDATE sequences SET name=?,active=?,skip_weekends=? WHERE id=?").run(v.name, +v.active, +v.skipWeekends, id);
      if (same) return getSequence(id);
      d.prepare("DELETE FROM sequence_steps WHERE sequence_id=?").run(id);
    } else
      d.prepare("INSERT INTO sequences(id,name,active,skip_weekends,created_at) VALUES(?,?,?,?,?)").run(
        id,
        v.name,
        +v.active,
        +v.skipWeekends,
        now.toISOString(),
      );
    const ins = d.prepare(
      "INSERT INTO sequence_steps(id,sequence_id,position,channel,delay_days,template_id,condition) VALUES(?,?,?,?,?,?,?)",
    );
    v.steps.forEach((s, i) => ins.run(randomUUID(), id, i, s.channel, s.delay_days, s.template_id, s.condition));
    return getSequence(id);
  });
}

export function duplicateSequence(id: string, now = new Date()) {
  const s = getSequence(id);
  return saveSequence({ name: (s.name + " copy").slice(0, 80), active: false, skipWeekends: s.skipWeekends, steps: s.steps }, now);
}
export function deleteSequence(id: string) {
  getSequence(id);
  const n = (db().prepare("SELECT count(*) n FROM lead_sequences WHERE sequence_id=?").get(id) as { n: number }).n;
  if (n) throw Error(`${n} lead(s) have been in this sequence. Turn it off instead of deleting it so their history stays.`);
  transaction(() => {
    db().prepare("DELETE FROM sequence_steps WHERE sequence_id=?").run(id);
    db().prepare("DELETE FROM sequences WHERE id=?").run(id);
  });
}
