import { createHash, randomBytes } from "node:crypto";
import { db } from "../store";
import { getProject, getProject as exists, newId, projectEvent, type Project } from "./projects";
import { getPortalSettings } from "./settings";

export type PortalLink = {
  id: string;
  project_id: string;
  label: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  last_opened_at: string | null;
  opens: number;
};
export const TOKEN = /^[a-f0-9]{48}$/;
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
const COLUMNS = "id,project_id,label,created_at,expires_at,revoked_at,last_opened_at,opens";

/** The token is returned once and only its hash is stored, so a leaked database does not leak working links. */
export function createLink(projectId: string, input: { label?: string; days?: number } = {}, now = new Date()) {
  const p = getProject(projectId);
  if (p.status === "closed") throw Error("This project is closed");
  const days = Math.min(365, Math.max(1, Math.floor(input.days ?? getPortalSettings().linkDays)));
  const token = randomBytes(24).toString("hex");
  const id = newId();
  db()
    .prepare("INSERT INTO portal_links(id,project_id,token_hash,label,created_at,expires_at) VALUES(?,?,?,?,?,?)")
    .run(id, projectId, hashToken(token), (input.label ?? "").trim().slice(0, 80), now.toISOString(), new Date(now.getTime() + days * 86_400_000).toISOString());
  projectEvent(projectId, "owner", "portal link created", `${input.label ?? ""} · ${days} days`, now);
  return { id, token };
}
export const links = (projectId: string) =>
  db().prepare(`SELECT ${COLUMNS} FROM portal_links WHERE project_id=? ORDER BY created_at DESC,rowid DESC`).all(projectId) as PortalLink[];
export const linkState = (l: PortalLink, now = new Date()) => (l.revoked_at ? "revoked" : l.expires_at <= now.toISOString() ? "expired" : "active");
export function revokeLink(projectId: string, id: string, now = new Date()) {
  exists(projectId);
  const r = db().prepare("UPDATE portal_links SET revoked_at=? WHERE id=? AND project_id=? AND revoked_at IS NULL").run(now.toISOString(), id, projectId);
  if (r.changes) projectEvent(projectId, "owner", "portal link revoked", "", now);
}
export function revokeAll(projectId: string, now = new Date()) {
  db().prepare("UPDATE portal_links SET revoked_at=? WHERE project_id=? AND revoked_at IS NULL").run(now.toISOString(), projectId);
}
export function extendLink(projectId: string, id: string, days: number, now = new Date()) {
  const d = Math.min(365, Math.max(1, Math.floor(days)));
  const r = db()
    .prepare("UPDATE portal_links SET expires_at=? WHERE id=? AND project_id=? AND revoked_at IS NULL")
    .run(new Date(now.getTime() + d * 86_400_000).toISOString(), id, projectId);
  if (!r.changes) throw Error("That link is revoked or does not exist");
  projectEvent(projectId, "owner", "portal link extended", `${d} days`, now);
}

export type Resolved = { state: "ok"; link: PortalLink; project: Project } | { state: "expired"; project: Project } | { state: "invalid" };
/** Token → the one project it opens. Everything the portal shows is then queried by this project id only. */
export function resolveLink(token: string, now = new Date()): Resolved {
  if (!TOKEN.test(token)) return { state: "invalid" };
  const l = db().prepare(`SELECT ${COLUMNS} FROM portal_links WHERE token_hash=?`).get(hashToken(token)) as PortalLink | undefined;
  if (!l || l.revoked_at) return { state: "invalid" };
  let project: Project;
  try {
    project = getProject(l.project_id);
  } catch {
    return { state: "invalid" };
  }
  if (project.status === "closed") return { state: "invalid" };
  if (l.expires_at <= now.toISOString()) return { state: "expired", project };
  return { state: "ok", link: l, project };
}
export function recordOpen(link: PortalLink, now = new Date()) {
  db().prepare("UPDATE portal_links SET opens=opens+1,last_opened_at=? WHERE id=?").run(now.toISOString(), link.id);
  // one event per link per hour keeps the history readable
  if (!link.last_opened_at || now.getTime() - Date.parse(link.last_opened_at) > 3_600_000) projectEvent(link.project_id, "client", "portal opened", link.label, now);
}
