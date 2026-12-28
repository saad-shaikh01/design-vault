import { z } from "zod";
import { db, add, get, transaction } from "../store";
import { log, profile } from "../model";
import { listInvoices, type Invoice } from "../billing/invoices";
import { getPortalSettings } from "./settings";
import { files } from "./uploads";
import { revokeAll } from "./links";
import { getProject, newId, projectEvent, touchLead, type Project } from "./projects";

/** Invoices the client sees for this project: issued and not void, for the same lead (or the project's own proposal). */
export function projectInvoices(p: Project): Invoice[] {
  // issued invoices are frozen records: after two leads were merged they still carry the removed lead's id, which lead_aliases resolves
  const ids = new Set([p.lead_id, ...(db().prepare("SELECT old_id FROM lead_aliases WHERE new_id=?").all(p.lead_id) as { old_id: string }[]).map((r) => r.old_id)]);
  const found = p.proposal_id
    ? listInvoices({ proposalId: p.proposal_id })
    : [...ids].flatMap((leadId) => listInvoices({ leadId }));
  return found.filter((i) => ids.has(i.lead_id) && i.status !== "draft" && i.status !== "void");
}

export type Gate = {
  ok: boolean;
  reason: string;
  invoices: { id: string; number: string | null; label: string; status: string; balance_minor: number; currency: string; counts: boolean }[];
};
/**
 * Delivery rule: final files are released only when the project has at least one issued invoice and every issued,
 * non-maintenance invoice has a zero balance (paid in full, or fully credited). Monthly maintenance invoices never block
 * handover. There is no override: record the payment, or issue a credit note, and the gate opens.
 */
export function deliveryGate(projectId: string): Gate {
  const p = getProject(projectId);
  const all = projectInvoices(p);
  const rows = all.map((i) => ({
    id: i.id,
    number: i.number,
    label: i.label,
    status: i.status,
    balance_minor: i.balance_minor,
    currency: i.currency,
    counts: i.kind !== "maintenance",
  }));
  const counted = rows.filter((r) => r.counts);
  if (!counted.length) return { ok: false, reason: "No invoice has been issued for this project yet. Issue the project invoice and record its payment first.", invoices: rows };
  const open = counted.filter((r) => r.balance_minor > 0);
  if (open.length)
    return { ok: false, reason: `${open.length} invoice${open.length === 1 ? " is" : "s are"} not paid in full (${open.map((o) => o.number ?? o.label).join(", ")}).`, invoices: rows };
  return { ok: true, reason: "All project invoices are paid.", invoices: rows };
}

export class DeliveryBlocked extends Error {}
export function deliver(projectId: string, now = new Date()) {
  return transaction(() => {
    const p = getProject(projectId);
    if (p.status === "delivered") throw Error("Already delivered");
    if (p.status === "closed") throw Error("This project is closed");
    const gate = deliveryGate(projectId);
    if (!gate.ok) throw new DeliveryBlocked(`Delivery is blocked: ${gate.reason}`);
    const held = files(projectId, "studio");
    if (!held.length) throw new DeliveryBlocked("Add at least one final file to deliver.");
    const ts = now.toISOString();
    db().prepare("UPDATE project_files SET released_at=? WHERE project_id=? AND direction='studio' AND deleted_at IS NULL AND released_at IS NULL").run(ts, projectId);
    db().prepare("UPDATE projects SET status='delivered',delivered_at=?,updated_at=? WHERE id=?").run(ts, ts, projectId);
    db().prepare("UPDATE project_milestones SET done_at=COALESCE(done_at,?) WHERE project_id=? AND title='Launch'").run(ts, projectId);
    db()
      .prepare("INSERT INTO testimonials(id,project_id,review_url,requested_at) VALUES(?,?,?,?) ON CONFLICT(project_id) DO NOTHING")
      .run(newId(), projectId, getPortalSettings().reviewUrl, ts);
    projectEvent(projectId, "owner", "delivered", `${held.length} file${held.length === 1 ? "" : "s"} released`, now);
    touchLead(p.lead_id, (l) => {
      if (l.stage !== "Lost") l.stage = "Delivered";
      log(l, `Project delivered · ${p.name}`);
    });
    return getProject(projectId);
  });
}
/** Takes delivered files back out of the client's reach (for example after a refund or a mistaken release). */
export function withdrawDelivery(projectId: string, now = new Date()) {
  const p = getProject(projectId);
  if (p.status !== "delivered") throw Error("This project is not delivered");
  const ts = now.toISOString();
  db().prepare("UPDATE project_files SET released_at=NULL WHERE project_id=? AND direction='studio'").run(projectId);
  db().prepare("UPDATE projects SET status='review',delivered_at=NULL,updated_at=? WHERE id=?").run(ts, projectId);
  projectEvent(projectId, "owner", "delivery withdrawn", "", now);
  return getProject(projectId);
}
export function closeProject(projectId: string, now = new Date()) {
  const p = getProject(projectId);
  if (p.status !== "delivered") throw Error("Deliver the project before closing it");
  const ts = now.toISOString();
  db().prepare("UPDATE projects SET status='closed',closed_at=?,updated_at=? WHERE id=?").run(ts, ts, projectId);
  revokeAll(projectId, now);
  projectEvent(projectId, "owner", "closed", "portal links revoked", now);
}
export const canDownloadFinal = (p: Project) => p.status === "delivered";

// ---------- testimonial

export type Testimonial = { id: string; project_id: string; status: "requested" | "received" | "declined"; review_url: string; text: string; author: string; may_publish: number; requested_at: string; received_at: string | null };
export const testimonial = (projectId: string) =>
  db().prepare("SELECT * FROM testimonials WHERE project_id=?").get(projectId) as Testimonial | undefined;
export function submitTestimonial(projectId: string, input: { text: string; author: string; mayPublish: boolean }, now = new Date()) {
  const t = testimonial(projectId);
  if (!t) throw Error("Not available yet");
  if (t.status === "received") throw Error("Thank you, we already have your words.");
  const v = z.object({ text: z.string().trim().min(10, "Please write a sentence or two").max(1500), author: z.string().trim().min(2).max(100) }).parse(input);
  db()
    .prepare("UPDATE testimonials SET status='received',text=?,author=?,may_publish=?,received_at=? WHERE id=?")
    .run(v.text, v.author, input.mayPublish ? 1 : 0, now.toISOString(), t.id);
  projectEvent(projectId, "client", "testimonial received", v.author, now);
}
export function setTestimonial(projectId: string, input: { status?: "requested" | "declined"; reviewUrl?: string }) {
  const t = testimonial(projectId);
  if (!t) throw Error("Deliver the project first");
  const v = z
    .object({ status: z.enum(["requested", "declined"]).optional(), reviewUrl: z.string().trim().max(500).refine((x) => !x || /^https:\/\/[^\s<>"']+$/i.test(x), "Use a full https:// link").optional() })
    .parse(input);
  db().prepare("UPDATE testimonials SET status=?,review_url=? WHERE id=?").run(t.status === "received" ? "received" : (v.status ?? t.status), v.reviewUrl ?? t.review_url, t.id);
}

// ---------- referrals

export type Referral = { id: string; referrer_lead_id: string; project_id: string | null; name: string; business: string; contact: string; note: string; status: "pending" | "added" | "dismissed"; lead_id: string | null; created_at: string };
const referralInput = z.object({
  name: z.string().trim().min(2, "Add their name").max(100),
  business: z.string().trim().max(140).default(""),
  contact: z.string().trim().min(3, "Add an email or phone number").max(160),
  note: z.string().trim().max(500).default(""),
});
export function submitReferral(projectId: string, input: unknown, now = new Date()) {
  const p = getProject(projectId);
  const v = referralInput.parse(input);
  const n = (db().prepare("SELECT COUNT(*) AS n FROM referrals WHERE project_id=?").get(projectId) as { n: number }).n;
  if (n >= 10) throw Error("You have sent a lot of referrals already. Thank you, we will be in touch about those.");
  const id = newId();
  db().prepare("INSERT INTO referrals(id,referrer_lead_id,project_id,name,business,contact,note,created_at) VALUES(?,?,?,?,?,?,?,?)").run(id, p.lead_id, projectId, v.name, v.business, v.contact, v.note, now.toISOString());
  projectEvent(projectId, "client", "referral sent", v.name, now);
  return id;
}
export const referrals = (projectId: string) =>
  db().prepare("SELECT * FROM referrals WHERE project_id=? ORDER BY created_at DESC,rowid DESC").all(projectId) as Referral[];
/** Turns a referral into a new lead with source "Referral" and a note of who sent it. Duplicates are refused, not merged. */
export function referralToLead(referralId: string, now = new Date()) {
  return transaction(() => {
    const r = db().prepare("SELECT * FROM referrals WHERE id=?").get(referralId) as Referral | undefined;
    if (!r) throw Error("Referral not found");
    if (r.status === "added") throw Error("Already added as a lead");
    const referrer = get(r.referrer_lead_id);
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.contact) ? r.contact : "";
    const phone = email ? "" : r.contact;
    const [id] = add([
      profile.parse({ name: r.business || r.name, contact: r.name, email, phone, source: "Referral", about: `Referred by ${referrer.profile.name}${r.note ? ` · ${r.note}` : ""}`.slice(0, 1800) }),
    ]);
    if (!id) throw Error("A lead with these details already exists");
    db().prepare("UPDATE referrals SET status='added',lead_id=? WHERE id=?").run(id, referralId);
    if (r.project_id) projectEvent(r.project_id, "owner", "referral added as lead", r.name, now);
    touchLead(r.referrer_lead_id, (l) => log(l, `Referral added · ${r.name}`));
    return id;
  });
}
export function dismissReferral(referralId: string) {
  db().prepare("UPDATE referrals SET status='dismissed' WHERE id=? AND status='pending'").run(referralId);
}
/** Referrals a client has made that became leads, for the referrer's workspace. */
export const referralCount = (leadId: string) =>
  (db().prepare("SELECT COUNT(*) AS n FROM referrals WHERE referrer_lead_id=? AND status='added'").get(leadId) as { n: number }).n;
