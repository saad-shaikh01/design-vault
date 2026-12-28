import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, get, save } from "../store";
import { log, score, type Lead } from "../model";
import { tagName } from "./bulk";
import { messagesForLead } from "../messaging/messages";
import { messagingStatus } from "../messaging/api";
import { listTemplates } from "../messaging/templates";

export type TimelineItem = { ts: string; type: string; text: string };
export type Task = {
  id: string;
  lead_id: string;
  due_at: string;
  title: string;
  done: number;
};

/** Appends a row to the activity timeline (tasks and anything not stored on the lead body). */
export function record(leadId: string, type: string, detail: string, ts = new Date().toISOString()) {
  db()
    .prepare("INSERT INTO activity(lead_id,ts,type,detail) VALUES(?,?,?,?)")
    .run(leadId, ts, type, detail);
}

/** Lead notes and history (stored on the lead) merged with activity rows, newest first. */
export function timeline(l: Lead, limit = 200): TimelineItem[] {
  const rows = db()
    .prepare(
      "SELECT ts,type,detail FROM activity WHERE lead_id=? ORDER BY ts DESC, id DESC LIMIT ?",
    )
    .all(l.id, limit) as { ts: string; type: string; detail: string }[];
  return [
    ...l.events.map((e) => ({ ts: e.date, type: "event", text: e.text })),
    ...rows.map((r) => ({ ts: r.ts, type: r.type, text: r.detail })),
  ]
    .sort((a, b) => b.ts.localeCompare(a.ts))
    .slice(0, limit);
}

export function tasksFor(leadId: string) {
  return db()
    .prepare(
      "SELECT id,lead_id,due_at,title,done FROM tasks WHERE lead_id=? ORDER BY done, (due_at IS NULL OR due_at=''), due_at, rowid",
    )
    .all(leadId) as Task[];
}

const title = z.string().trim().min(1).max(200);
const due = z.union([z.iso.date(), z.literal("")]).default("");

export function addTask(leadId: string, input: { title: unknown; due?: unknown }) {
  get(leadId);
  const t = title.parse(input.title);
  const d = due.parse(input.due ?? "");
  const id = randomUUID();
  db()
    .prepare("INSERT INTO tasks(id,lead_id,due_at,title,done) VALUES(?,?,?,?,0)")
    .run(id, leadId, d || null, t);
  record(leadId, "task", "Task added · " + t + (d ? " · due " + d : ""));
  return id;
}
export function setTask(leadId: string, taskId: string, done: boolean) {
  const row = db()
    .prepare("SELECT title FROM tasks WHERE id=? AND lead_id=?")
    .get(taskId, leadId) as { title: string } | undefined;
  if (!row) throw Error("Task not found");
  db().prepare("UPDATE tasks SET done=? WHERE id=?").run(+done, taskId);
  record(leadId, "task", (done ? "Task done · " : "Task reopened · ") + row.title);
}
export function deleteTask(leadId: string, taskId: string) {
  const r = db()
    .prepare("DELETE FROM tasks WHERE id=? AND lead_id=?")
    .run(taskId, leadId);
  if (!r.changes) throw Error("Task not found");
}

/** Replaces the lead's tags; recorded on the timeline. */
export function setTags(l: Lead, input: unknown) {
  const tags = z.array(tagName).max(20).parse(input);
  const seen = new Set<string>();
  const next = tags.filter((t) => {
    const k = t.toLowerCase();
    return seen.has(k) ? false : (seen.add(k), true);
  });
  const before = (l.tags ?? []).join(",");
  if (before === next.join(",")) return false;
  l.tags = next;
  log(l, "Tags · " + (next.join(", ") || "none"));
  return true;
}

export function workspace(id: string) {
  const l = get(id);
  return {
    lead: l,
    /** server-side total: the owner may have changed the scoring weights */
    score: score(l),
    timeline: timeline(l),
    tasks: tasksFor(id),
    messages: messagesForLead(id),
    messaging: messagingStatus(),
    templates: listTemplates().filter((t) => t.active),
  };
}

export function saveTags(id: string, version: unknown, input: unknown) {
  const l = get(id);
  if (l.version !== Number(version))
    throw Error("Record changed. Refresh before editing.");
  if (setTags(l, input)) save(l);
}
