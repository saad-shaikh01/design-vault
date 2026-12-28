import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, get } from "../store";
import { record } from "./util";

/** Tasks and reminders across every lead, with a month calendar. The per-lead helpers in api/workspace keep working. */
export const taskKinds = ["task", "reminder"] as const;
export type CrmTask = {
  id: string;
  lead_id: string;
  lead_name: string;
  title: string;
  kind: (typeof taskKinds)[number];
  due_at: string;
  due_time: string;
  done: number;
  note: string;
  contact_id: string | null;
};

const due = z.union([z.iso.date(), z.literal("")]).default("");
const time = z.union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a 24-hour time such as 09:30"), z.literal("")]).default("");
export const taskInput = z.object({
  title: z.string().trim().min(1).max(200),
  due,
  time,
  kind: z.enum(taskKinds).default("task"),
  note: z.string().trim().max(500).default(""),
  contactId: z.string().max(80).nullish(),
});

export function addCrmTask(leadId: string, input: unknown, now = new Date()) {
  get(leadId);
  const t = taskInput.parse(input);
  if (t.time && !t.due) throw Error("Choose a date for the reminder time");
  if (t.contactId && !db().prepare("SELECT 1 FROM contacts WHERE id=? AND lead_id=?").get(t.contactId, leadId))
    throw Error("Contact not found for this lead");
  const id = randomUUID();
  db()
    .prepare("INSERT INTO tasks(id,lead_id,due_at,title,done,kind,due_time,contact_id,note,created_at) VALUES(?,?,?,?,0,?,?,?,?,?)")
    .run(id, leadId, t.due || null, t.title, t.kind, t.time, t.contactId ?? null, t.note, now.toISOString());
  record(leadId, "task", (t.kind === "reminder" ? "Reminder added · " : "Task added · ") + t.title + (t.due ? " · due " + t.due + (t.time ? " " + t.time : "") : ""), now.toISOString());
  return id;
}

export function rescheduleTask(taskId: string, dueDate: unknown, dueTime: unknown = "") {
  const d = z.iso.date().parse(dueDate);
  const tm = time.parse(dueTime);
  const row = db().prepare("SELECT lead_id,title FROM tasks WHERE id=?").get(taskId) as { lead_id: string; title: string } | undefined;
  if (!row) throw Error("Task not found");
  db().prepare("UPDATE tasks SET due_at=?,due_time=? WHERE id=?").run(d, tm, taskId);
  record(row.lead_id, "task", "Task rescheduled · " + row.title + " · " + d + (tm ? " " + tm : ""));
}

const cols = `t.id,t.lead_id,COALESCE(i.name,'(deleted lead)') lead_name,t.title,t.kind,COALESCE(t.due_at,'') due_at,t.due_time,t.done,t.note,t.contact_id`;
const order = "ORDER BY t.done, (t.due_at IS NULL OR t.due_at=''), t.due_at, t.due_time, t.rowid";

/** Open tasks first (overdue, today, later, undated), optionally within [from, to] inclusive dates. */
export function listCrmTasks(opts: { from?: string; to?: string; done?: boolean; limit?: number } = {}) {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.from) {
    where.push("t.due_at >= ?");
    args.push(z.iso.date().parse(opts.from));
  }
  if (opts.to) {
    where.push("t.due_at <= ?");
    args.push(z.iso.date().parse(opts.to));
  }
  if (opts.done !== undefined) {
    where.push("t.done = ?");
    args.push(+opts.done);
  }
  return db()
    .prepare(`SELECT ${cols} FROM tasks t LEFT JOIN leads_index i ON i.id=t.lead_id${where.length ? " WHERE " + where.join(" AND ") : ""} ${order} LIMIT ?`)
    .all(...args, Math.min(opts.limit ?? 500, 2000)) as CrmTask[];
}

/** Month view: each day of the month with its tasks. `month` is YYYY-MM; weeks start on Monday and the grid pads to full weeks. */
export function calendar(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw Error("Month must look like 2026-06");
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const start = new Date(Date.UTC(y, m - 1, 1 - offset));
  const lastDay = new Date(Date.UTC(y, m, 0));
  const weeks = Math.ceil((offset + lastDay.getUTCDate()) / 7);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const end = new Date(start.getTime() + (weeks * 7 - 1) * 86400000);
  const tasks = listCrmTasks({ from: iso(start), to: iso(end), limit: 2000 });
  const byDay = new Map<string, CrmTask[]>();
  for (const t of tasks) byDay.set(t.due_at, [...(byDay.get(t.due_at) ?? []), t]);
  const days = Array.from({ length: weeks * 7 }, (_, i) => {
    const date = iso(new Date(start.getTime() + i * 86400000));
    return { date, inMonth: date.startsWith(month), tasks: byDay.get(date) ?? [] };
  });
  return { month, days };
}
