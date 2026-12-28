import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db, get, save, transaction } from "../store";
import { log, type Lead } from "../model";
import { getPortalSettings } from "./settings";

export type Actor = "owner" | "client" | "system";
export type ProjectStatus = "brief" | "active" | "review" | "delivered" | "closed";
export const OPEN_STATUSES: ProjectStatus[] = ["brief", "active", "review"];
export const newId = () => randomBytes(12).toString("hex");
export const ID = /^[a-f0-9]{24}$/;
type Row = Record<string, unknown>;

export const briefSchema = z.object({
  goals: z.string().trim().max(1500).default(""),
  audience: z.string().trim().max(1000).default(""),
  pages: z.string().trim().max(1000).default(""),
  style: z.string().trim().max(1000).default(""),
  examples: z.string().trim().max(1000).default(""),
  deadline: z.string().trim().max(120).default(""),
  other: z.string().trim().max(1500).default(""),
});
export type Brief = z.output<typeof briefSchema>;
export const briefFields: { key: keyof Brief; label: string; hint: string }[] = [
  { key: "goals", label: "What should the website achieve?", hint: "For example more bookings, calls or enquiries." },
  { key: "audience", label: "Who are your customers?", hint: "Who visits, and what do they need from you?" },
  { key: "pages", label: "Pages and sections you need", hint: "Home, services, prices, contact, gallery…" },
  { key: "style", label: "Style, colours and tone", hint: "Anything you like or want to avoid." },
  { key: "examples", label: "Websites you like", hint: "Links to examples, yours or others." },
  { key: "deadline", label: "Date you need it by", hint: "A real date or event, if there is one." },
  { key: "other", label: "Anything else", hint: "Special requests, things we should know." },
];

export type Project = {
  id: string;
  lead_id: string;
  proposal_id: string | null;
  name: string;
  package_name: string;
  status: ProjectStatus;
  revision_cap: number;
  preview_url: string;
  brief: Brief;
  created_at: string;
  updated_at: string;
  delivered_at: string | null;
  closed_at: string | null;
};
const parseBrief = (s: unknown): Brief => {
  try {
    return briefSchema.parse(JSON.parse(String(s)));
  } catch {
    return briefSchema.parse({});
  }
};
const toProject = (r: Row): Project => ({ ...(r as unknown as Project), brief: parseBrief(r.brief) });

export function projectEvent(projectId: string, actor: Actor, action: string, detail = "", now = new Date()) {
  db()
    .prepare("INSERT INTO project_events(project_id,ts,actor,action,detail) VALUES(?,?,?,?,?)")
    .run(projectId, now.toISOString(), actor, action, detail.slice(0, 300));
}
export const eventsFor = (projectId: string, limit = 80) =>
  db()
    .prepare("SELECT ts,actor,action,detail FROM project_events WHERE project_id=? ORDER BY id DESC LIMIT ?")
    .all(projectId, limit) as { ts: string; actor: Actor; action: string; detail: string }[];

/** Same optimistic-retry pattern as billing: lead bodies change under us when other work saves them. */
export function touchLead(leadId: string, change: (l: Lead) => void) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const l = get(leadId);
      change(l);
      save(l);
      return;
    } catch (e) {
      if (attempt || !(e instanceof Error) || !/Changed by another/.test(e.message)) throw e;
    }
  }
}

// ---------- packages and revision caps

export function packageCap(packageId: string): number | undefined {
  const r = db().prepare("SELECT cap FROM package_revision_caps WHERE package_id=?").get(packageId) as { cap: number } | undefined;
  return r?.cap;
}
export function setPackageCap(packageId: string, cap: number | null) {
  z.string().min(1).max(80).parse(packageId);
  if (cap === null) return void db().prepare("DELETE FROM package_revision_caps WHERE package_id=?").run(packageId);
  const c = z.number().int().min(0).max(20).parse(cap);
  db()
    .prepare("INSERT INTO package_revision_caps(package_id,cap) VALUES(?,?) ON CONFLICT(package_id) DO UPDATE SET cap=excluded.cap")
    .run(packageId, c);
}
export const packageCaps = () =>
  Object.fromEntries((db().prepare("SELECT package_id,cap FROM package_revision_caps").all() as { package_id: string; cap: number }[]).map((r) => [r.package_id, r.cap]));

// ---------- projects

export const DEFAULT_ASSETS = [
  { label: "Logo", hint: "PNG, JPG or PDF. A vector PDF is best." },
  { label: "Photos", hint: "Your premises, team and work. Original sizes are fine." },
  { label: "Text and prices", hint: "Opening hours, services, prices, about text (a document or plain text)." },
  { label: "Domain access", hint: "Tell us who holds your domain. Never send passwords here; we arrange a safe handover." },
];
export const DEFAULT_HANDOVER = [
  { label: "Domain and DNS", hint: "Domain points at the new site and renewals are in the client's name." },
  { label: "Analytics", hint: "Analytics property created and shared with the client." },
  { label: "Contact form routing", hint: "Enquiries reach the right inbox; a test message was received." },
  { label: "Backups", hint: "Backup location and restore steps explained." },
  { label: "Credentials handed over", hint: "Handed over through the client's password manager or in person. Studio stores only this status." },
];
const DEFAULT_MILESTONES = ["Brief and materials received", "Design preview ready", "Revisions complete", "Launch"];

const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => !v || /^https?:\/\/[^\s<>"']+$/i.test(v), "Use a full link starting with https://");

export function getProject(id: string): Project {
  const r = db().prepare("SELECT * FROM projects WHERE id=?").get(id) as Row | undefined;
  if (!r) throw Error("Project not found");
  return toProject(r);
}
export const findProject = (id: string) => {
  try {
    return getProject(id);
  } catch {
    return undefined;
  }
};

export function createProject(
  input: { leadId: string; name?: string; packageId?: string; packageName?: string; proposalId?: string; revisionCap?: number },
  now = new Date(),
): Project {
  return transaction(() => {
    const lead = get(input.leadId);
    const settings = getPortalSettings();
    const cap = input.revisionCap ?? (input.packageId ? packageCap(input.packageId) : undefined) ?? settings.defaultRevisionCap;
    const id = newId();
    const ts = now.toISOString();
    const name = z.string().trim().min(1).max(140).parse(input.name || `${lead.profile.name} website`);
    db()
      .prepare(
        "INSERT INTO projects(id,lead_id,proposal_id,name,package_name,status,revision_cap,brief,created_at,updated_at) VALUES(?,?,?,?,?,'brief',?,'{}',?,?)",
      )
      .run(id, lead.id, input.proposalId ?? null, name, (input.packageName ?? "").slice(0, 120), z.number().int().min(0).max(20).parse(cap), ts, ts);
    const item = db().prepare("INSERT INTO project_checklist(id,project_id,kind,label,hint,position) VALUES(?,?,?,?,?,?)");
    DEFAULT_ASSETS.forEach((a, i) => item.run(newId(), id, "asset", a.label, a.hint, i));
    DEFAULT_HANDOVER.forEach((a, i) => item.run(newId(), id, "handover", a.label, a.hint, i));
    const ms = db().prepare("INSERT INTO project_milestones(id,project_id,title,position) VALUES(?,?,?,?)");
    DEFAULT_MILESTONES.forEach((t, i) => ms.run(newId(), id, t, i));
    projectEvent(id, "owner", "created", name, now);
    touchLead(lead.id, (l) => log(l, `Project started · ${name}`));
    return getProject(id);
  });
}

export function listProjects(opts: { leadId?: string; status?: string } = {}) {
  const where: string[] = [];
  const args: string[] = [];
  if (opts.leadId) {
    where.push("lead_id=?");
    args.push(opts.leadId);
  }
  if (opts.status) {
    where.push("status=?");
    args.push(opts.status);
  }
  return (db().prepare(`SELECT * FROM projects ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC`).all(...args) as Row[]).map(toProject);
}

export const projectPatch = z.object({
  name: z.string().trim().min(1).max(140).optional(),
  preview_url: httpsUrl.optional(),
  revision_cap: z.coerce.number().int().min(0).max(20).optional(),
  status: z.enum(["brief", "active", "review"]).optional(),
  brief: briefSchema.partial().optional(),
});
export function saveProject(id: string, input: unknown, actor: Actor = "owner", now = new Date()) {
  const p = getProject(id);
  const v = projectPatch.parse(input);
  if (p.status === "closed") throw Error("This project is closed");
  if (v.status && p.status === "delivered") throw Error("A delivered project cannot go back; withdraw the delivery first");
  const brief = v.brief ? { ...p.brief, ...v.brief } : p.brief;
  db()
    .prepare("UPDATE projects SET name=?,preview_url=?,revision_cap=?,status=?,brief=?,updated_at=? WHERE id=?")
    .run(v.name ?? p.name, v.preview_url ?? p.preview_url, v.revision_cap ?? p.revision_cap, v.status ?? p.status, JSON.stringify(brief), now.toISOString(), id);
  if (v.brief) projectEvent(id, actor, "brief saved", "", now);
  if (v.preview_url !== undefined && v.preview_url !== p.preview_url) projectEvent(id, actor, "preview link changed", v.preview_url, now);
  return getProject(id);
}

// ---------- checklist

export type ChecklistItem = {
  id: string;
  project_id: string;
  kind: "asset" | "handover";
  label: string;
  hint: string;
  status: "pending" | "provided" | "na";
  note: string;
  position: number;
  provided_at: string | null;
};
const SECRET =
  /(pass(word|wd|code|phrase)?|pwd|secret|api[ _-]?key|token|otp|2fa|passcode|login|credential)s?\s*(is|are)?\s*[:=]\s*\S+|\/\/[^\s/@]+:[^\s/@]+@/i;
/** Credentials are never stored: free text that looks like one is refused, only a "provided" status is kept. */
export const noSecrets = (s: string) => {
  if (SECRET.test(s)) throw Error("That looks like a password or key. Do not type credentials here; Studio only records that they were handed over.");
  return s;
};
export const checklist = (projectId: string, kind?: "asset" | "handover") =>
  db()
    .prepare(`SELECT * FROM project_checklist WHERE project_id=? ${kind ? "AND kind=?" : ""} ORDER BY kind,position,rowid`)
    .all(...(kind ? [projectId, kind] : [projectId])) as ChecklistItem[];
export function checklistItem(projectId: string, id: string) {
  const r = db().prepare("SELECT * FROM project_checklist WHERE id=? AND project_id=?").get(id, projectId) as ChecklistItem | undefined;
  if (!r) throw Error("Checklist item not found");
  return r;
}
export function addChecklistItem(projectId: string, input: { kind: "asset" | "handover"; label: string; hint?: string }) {
  getProject(projectId);
  const v = z.object({ kind: z.enum(["asset", "handover"]), label: z.string().trim().min(1).max(100), hint: z.string().trim().max(300).default("") }).parse(input);
  const pos = (db().prepare("SELECT COALESCE(MAX(position),-1)+1 AS n FROM project_checklist WHERE project_id=? AND kind=?").get(projectId, v.kind) as { n: number }).n;
  const id = newId();
  db().prepare("INSERT INTO project_checklist(id,project_id,kind,label,hint,position) VALUES(?,?,?,?,?,?)").run(id, projectId, v.kind, v.label, noSecrets(v.hint), pos);
  return id;
}
export function setChecklistItem(projectId: string, id: string, input: unknown, actor: Actor = "owner", now = new Date()) {
  const cur = checklistItem(projectId, id);
  const v = z
    .object({ status: z.enum(["pending", "provided", "na"]).optional(), note: z.string().trim().max(300).optional(), label: z.string().trim().min(1).max(100).optional(), hint: z.string().trim().max(300).optional() })
    .parse(input);
  if (actor === "client" && cur.kind !== "asset") throw Error("Item not found");
  if (actor === "client" && (v.label !== undefined || v.hint !== undefined)) throw Error("Item not found");
  const status = v.status ?? cur.status;
  db()
    .prepare("UPDATE project_checklist SET status=?,note=?,label=?,hint=?,provided_at=? WHERE id=?")
    .run(status, noSecrets(v.note ?? cur.note), v.label ?? cur.label, noSecrets(v.hint ?? cur.hint), status === "provided" ? (cur.provided_at ?? now.toISOString()) : null, id);
  if (v.status && v.status !== cur.status) projectEvent(projectId, actor, `${cur.kind} ${v.status}`, cur.label, now);
}
export function deleteChecklistItem(projectId: string, id: string) {
  checklistItem(projectId, id);
  db().prepare("UPDATE project_files SET checklist_id=NULL WHERE checklist_id=?").run(id);
  db().prepare("DELETE FROM project_checklist WHERE id=? AND project_id=?").run(id, projectId);
}

// ---------- milestones

export type Milestone = { id: string; project_id: string; title: string; due_date: string | null; done_at: string | null; position: number };
export const milestones = (projectId: string) =>
  db().prepare("SELECT * FROM project_milestones WHERE project_id=? ORDER BY position,rowid").all(projectId) as Milestone[];
export function addMilestone(projectId: string, input: { title: string; due_date?: string | null }) {
  getProject(projectId);
  const v = z.object({ title: z.string().trim().min(1).max(120), due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish() }).parse(input);
  const pos = (db().prepare("SELECT COALESCE(MAX(position),-1)+1 AS n FROM project_milestones WHERE project_id=?").get(projectId) as { n: number }).n;
  const id = newId();
  db().prepare("INSERT INTO project_milestones(id,project_id,title,due_date,position) VALUES(?,?,?,?,?)").run(id, projectId, v.title, v.due_date ?? null, pos);
  return id;
}
export function saveMilestone(projectId: string, id: string, input: unknown, now = new Date()) {
  const cur = db().prepare("SELECT * FROM project_milestones WHERE id=? AND project_id=?").get(id, projectId) as Milestone | undefined;
  if (!cur) throw Error("Milestone not found");
  const v = z
    .object({ title: z.string().trim().min(1).max(120).optional(), due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), done: z.boolean().optional() })
    .parse(input);
  const done = v.done === undefined ? cur.done_at : v.done ? (cur.done_at ?? now.toISOString()) : null;
  db()
    .prepare("UPDATE project_milestones SET title=?,due_date=?,done_at=? WHERE id=?")
    .run(v.title ?? cur.title, v.due_date === undefined ? cur.due_date : v.due_date, done, id);
  if (v.done !== undefined && !!done !== !!cur.done_at) projectEvent(projectId, "owner", done ? "milestone done" : "milestone reopened", cur.title, now);
}
export function deleteMilestone(projectId: string, id: string) {
  db().prepare("DELETE FROM project_milestones WHERE id=? AND project_id=?").run(id, projectId);
}
/** Share of milestones done, 0–100. */
export const progress = (projectId: string) => {
  const m = milestones(projectId);
  return m.length ? Math.round((m.filter((x) => x.done_at).length / m.length) * 100) : 0;
};

// ---------- revisions

export type Revision = { id: string; project_id: string; seq: number; title: string; detail: string; source: "client" | "owner"; status: "requested" | "in_progress" | "done" | "declined"; created_at: string; resolved_at: string | null };
export const revisions = (projectId: string) =>
  db().prepare("SELECT * FROM project_revisions WHERE project_id=? ORDER BY seq DESC").all(projectId) as Revision[];
/** Rounds the client has used: their requests that were not declined. */
export const revisionUsage = (projectId: string) => {
  const p = getProject(projectId);
  const used = (db().prepare("SELECT COUNT(*) AS n FROM project_revisions WHERE project_id=? AND source='client' AND status<>'declined'").get(projectId) as { n: number }).n;
  return { used, cap: p.revision_cap, left: Math.max(0, p.revision_cap - used) };
};
export class CapError extends Error {}
export function requestRevision(projectId: string, input: { title: string; detail?: string }, source: "client" | "owner", now = new Date()) {
  return transaction(() => {
    const p = getProject(projectId);
    if (p.status === "closed") throw Error("This project is closed");
    const v = z.object({ title: z.string().trim().min(1).max(120), detail: z.string().trim().max(2000).default("") }).parse(input);
    if (source === "client") {
      const u = revisionUsage(projectId);
      if (u.left <= 0) throw new CapError(`All ${u.cap} revision round${u.cap === 1 ? "" : "s"} in your package are used. Message us to arrange an extra round.`);
    }
    const seq = (db().prepare("SELECT COALESCE(MAX(seq),0)+1 AS n FROM project_revisions WHERE project_id=?").get(projectId) as { n: number }).n;
    const id = newId();
    db().prepare("INSERT INTO project_revisions(id,project_id,seq,title,detail,source,created_at) VALUES(?,?,?,?,?,?,?)").run(id, projectId, seq, v.title, v.detail, source, now.toISOString());
    projectEvent(projectId, source, "revision requested", `#${seq} ${v.title}`, now);
    return id;
  });
}
export function setRevisionStatus(projectId: string, id: string, status: Revision["status"], now = new Date()) {
  const s = z.enum(["requested", "in_progress", "done", "declined"]).parse(status);
  const r = db().prepare("SELECT * FROM project_revisions WHERE id=? AND project_id=?").get(id, projectId) as Revision | undefined;
  if (!r) throw Error("Revision not found");
  db().prepare("UPDATE project_revisions SET status=?,resolved_at=? WHERE id=?").run(s, s === "done" || s === "declined" ? now.toISOString() : null, id);
  projectEvent(projectId, "owner", `revision ${s}`, `#${r.seq} ${r.title}`, now);
}

// ---------- approvals

export type Approval = { id: string; project_id: string; title: string; detail: string; status: "pending" | "approved" | "changes"; requested_at: string; decided_at: string | null; decided_name: string; comment: string };
export const approvals = (projectId: string) =>
  db().prepare("SELECT * FROM project_approvals WHERE project_id=? ORDER BY requested_at DESC,rowid DESC").all(projectId) as Approval[];
export function requestApproval(projectId: string, input: { title: string; detail?: string }, now = new Date()) {
  const p = getProject(projectId);
  if (p.status === "closed") throw Error("This project is closed");
  const v = z.object({ title: z.string().trim().min(1).max(120), detail: z.string().trim().max(1000).default("") }).parse(input);
  const id = newId();
  db().prepare("INSERT INTO project_approvals(id,project_id,title,detail,requested_at) VALUES(?,?,?,?,?)").run(id, projectId, v.title, v.detail, now.toISOString());
  projectEvent(projectId, "owner", "approval requested", v.title, now);
  return id;
}
export function deleteApproval(projectId: string, id: string) {
  db().prepare("DELETE FROM project_approvals WHERE id=? AND project_id=? AND status='pending'").run(id, projectId);
}
export function decideApproval(projectId: string, id: string, input: { approve: boolean; name: string; comment?: string }, now = new Date()) {
  return transaction(() => {
    const a = db().prepare("SELECT * FROM project_approvals WHERE id=? AND project_id=?").get(id, projectId) as Approval | undefined;
    if (!a) throw Error("Approval not found");
    if (a.status !== "pending") throw Error("This approval was already answered");
    const v = z.object({ name: z.string().trim().min(2).max(100), comment: z.string().trim().max(1000).default("") }).parse({ name: input.name, comment: input.comment });
    if (!input.approve && !v.comment) throw Error("Say what should change");
    if (!input.approve) requestRevision(projectId, { title: `Changes to: ${a.title}`.slice(0, 120), detail: v.comment }, "client", now);
    db().prepare("UPDATE project_approvals SET status=?,decided_at=?,decided_name=?,comment=? WHERE id=?").run(input.approve ? "approved" : "changes", now.toISOString(), v.name, v.comment, id);
    projectEvent(projectId, "client", input.approve ? "approved" : "asked for changes", `${a.title} · ${v.name}`, now);
  });
}

// ---------- messages

export type Message = { id: string; project_id: string; sender: "client" | "studio"; body: string; created_at: string; read_at: string | null };
export const messages = (projectId: string) =>
  db().prepare("SELECT * FROM project_messages WHERE project_id=? ORDER BY created_at,rowid").all(projectId) as Message[];
export function addMessage(projectId: string, sender: "client" | "studio", body: string, now = new Date()) {
  getProject(projectId);
  const text = z.string().trim().min(1, "Write a message first").max(2000).parse(body);
  const id = newId();
  db().prepare("INSERT INTO project_messages(id,project_id,sender,body,created_at) VALUES(?,?,?,?,?)").run(id, projectId, sender, text, now.toISOString());
  projectEvent(projectId, sender === "client" ? "client" : "owner", "message", text.slice(0, 80), now);
  return id;
}
export const markMessagesRead = (projectId: string, now = new Date()) =>
  void db().prepare("UPDATE project_messages SET read_at=? WHERE project_id=? AND sender='client' AND read_at IS NULL").run(now.toISOString(), projectId);
export const unreadCount = (projectId: string) =>
  (db().prepare("SELECT COUNT(*) AS n FROM project_messages WHERE project_id=? AND sender='client' AND read_at IS NULL").get(projectId) as { n: number }).n;
