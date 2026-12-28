import { z } from "zod";
import { all, db, get } from "../store";
import { listPackages } from "../billing/packages";
import { getPortalSettings, savePortalSettings } from "./settings";
import {
  addChecklistItem, addMessage, addMilestone, approvals, briefFields, checklist, createProject, deleteApproval,
  deleteChecklistItem, deleteMilestone, eventsFor, getProject, ID, listProjects, markMessagesRead, messages, milestones, packageCaps,
  progress, requestApproval, requestRevision, revisions, revisionUsage, saveMilestone, saveProject, setChecklistItem, setPackageCap,
  setRevisionStatus, unreadCount, projectEvent, type Project,
} from "./projects";
import { createLink, extendLink, links, linkState, revokeLink } from "./links";
import { addFile, files, removeFile } from "./uploads";
import { closeProject, deliver, deliveryGate, dismissReferral, projectInvoices, referralToLead, referrals, setTestimonial, testimonial, withdrawDelivery } from "./delivery";

const leadName = (id: string) => {
  try {
    return get(id).profile.name;
  } catch {
    return "(removed lead)";
  }
};
const summary = (p: Project) => ({
  ...p,
  lead_name: leadName(p.lead_id),
  progress: progress(p.id),
  unread: unreadCount(p.id),
  pending_approvals: approvals(p.id).filter((a) => a.status === "pending").length,
  open_revisions: revisions(p.id).filter((r) => r.status === "requested" || r.status === "in_progress").length,
});

export function portalGet(q: URLSearchParams, origin = "") {
  void origin;
  const pid = q.get("project");
  if (pid) {
    if (!ID.test(pid)) throw Error("Project not found");
    const p = getProject(pid);
    return {
      project: summary(p),
      brief_fields: briefFields,
      checklist: checklist(pid),
      milestones: milestones(pid),
      files: files(pid).map(({ storage_key: _k, ...f }) => (void _k, f)),
      revisions: revisions(pid),
      usage: revisionUsage(pid),
      approvals: approvals(pid),
      messages: messages(pid),
      links: links(pid).map((l) => ({ ...l, state: linkState(l) })),
      events: eventsFor(pid),
      gate: deliveryGate(pid),
      invoices: projectInvoices(p).map((i) => ({ id: i.id, number: i.number, label: i.label, status: i.status, total_minor: i.total_minor, balance_minor: i.balance_minor, currency: i.currency })),
      testimonial: testimonial(pid) ?? null,
      referrals: referrals(pid),
      settings: getPortalSettings(),
    };
  }
  const lq = q.get("leads");
  if (lq !== null) {
    return {
      leads: db()
        .prepare("SELECT id,name,city,stage FROM leads_index WHERE name LIKE ? ESCAPE '\\' ORDER BY (stage='Won') DESC,name LIMIT 10")
        .all("%" + lq.replace(/[\\%_]/g, "\\$&") + "%"),
    };
  }
  const lead = q.get("lead");
  if (lead) return { projects: listProjects({ leadId: lead }).map(summary) };
  const status = q.get("status") ?? "";
  const projects = listProjects({ status: status || undefined }).map(summary);
  const have = new Set(listProjects().map((p) => p.lead_id));
  const ready = all()
    .filter((l) => l.stage === "Won" && !have.has(l.id))
    .map((l) => ({ id: l.id, name: l.profile.name, city: l.profile.city }));
  return {
    projects,
    ready,
    settings: getPortalSettings(),
    packages: listPackages(false)
      .filter((k) => k.kind === "package")
      .map((k) => ({ id: k.id, name: k.name, cap: packageCaps()[k.id] ?? null })),
  };
}

const id = (b: Record<string, unknown>, k = "id") => z.string().min(1).max(80).parse(b[k]);
const pid = (b: Record<string, unknown>) => z.string().regex(/^[a-f0-9]{24}$/).parse(b.projectId);

export async function portalPost(b: Record<string, unknown>, origin = "") {
  const op = z.string().parse(b.op);
  switch (op) {
    case "settings": {
      savePortalSettings(b.settings);
      return { message: "Portal settings saved" };
    }
    case "package-cap": {
      setPackageCap(id(b, "packageId"), b.cap === null || b.cap === "" ? null : Number(b.cap));
      return { message: "Revision limit saved" };
    }
    case "project-create": {
      const pkgId = typeof b.packageId === "string" && b.packageId ? b.packageId : undefined;
      const pkg = pkgId ? listPackages().find((k) => k.id === pkgId) : undefined;
      const p = createProject({ leadId: z.string().parse(b.leadId), name: typeof b.name === "string" ? b.name : undefined, packageId: pkgId, packageName: pkg?.name });
      return { message: "Project started", id: p.id };
    }
    case "project-save": {
      saveProject(pid(b), b.project);
      return { message: "Saved" };
    }
    case "checklist-add": {
      addChecklistItem(pid(b), b.item as never);
      return { message: "Item added" };
    }
    case "checklist-set": {
      setChecklistItem(pid(b), id(b), b.item);
      return { message: "Saved" };
    }
    case "checklist-delete": {
      deleteChecklistItem(pid(b), id(b));
      return { message: "Item removed" };
    }
    case "milestone-add": {
      addMilestone(pid(b), b.milestone as never);
      return { message: "Milestone added" };
    }
    case "milestone-set": {
      saveMilestone(pid(b), id(b), b.milestone);
      return { message: "Saved" };
    }
    case "milestone-delete": {
      deleteMilestone(pid(b), id(b));
      return { message: "Milestone removed" };
    }
    case "revision-add": {
      requestRevision(pid(b), b.revision as never, "owner");
      return { message: "Revision logged (does not use the client's allowance)" };
    }
    case "revision-status": {
      setRevisionStatus(pid(b), id(b), z.string().parse(b.status) as never);
      return { message: "Updated" };
    }
    case "approval-request": {
      requestApproval(pid(b), b.approval as never);
      return { message: "Approval requested. The client sees it in their portal." };
    }
    case "approval-delete": {
      deleteApproval(pid(b), id(b));
      return { message: "Removed" };
    }
    case "message-send": {
      addMessage(pid(b), "studio", z.string().parse(b.body));
      return { message: "Message posted in the portal. Nothing was emailed." };
    }
    case "messages-read": {
      markMessagesRead(pid(b));
      return { message: "Marked as read" };
    }
    case "link-create": {
      const { token, id: lid } = createLink(pid(b), { label: typeof b.label === "string" ? b.label : "", days: typeof b.days === "number" ? b.days : undefined });
      return { message: "Link created. Copy it now: it cannot be shown again.", id: lid, link: `${origin}/portal/${token}` };
    }
    case "link-revoke": {
      revokeLink(pid(b), id(b));
      return { message: "Link revoked. It stops working immediately." };
    }
    case "link-extend": {
      extendLink(pid(b), id(b), z.number().int().min(1).max(365).parse(b.days));
      return { message: "Link extended" };
    }
    case "file-delete": {
      await removeFile(pid(b), id(b));
      return { message: "File removed" };
    }
    case "deliver": {
      const p = deliver(pid(b));
      return { message: "Delivered. Final files are now downloadable in the client's portal.", id: p.id };
    }
    case "undeliver": {
      withdrawDelivery(pid(b));
      return { message: "Delivery withdrawn. Final files are hidden again." };
    }
    case "close": {
      closeProject(pid(b));
      return { message: "Project closed and all portal links revoked" };
    }
    case "testimonial": {
      setTestimonial(pid(b), (b.testimonial as never) ?? {});
      return { message: "Saved" };
    }
    case "referral-add": {
      const lid = referralToLead(id(b));
      return { message: "Added as a new lead with source “Referral”", id: lid };
    }
    case "referral-dismiss": {
      dismissReferral(id(b));
      return { message: "Dismissed" };
    }
    default:
      throw Error("Unknown action");
  }
}

/** Owner upload of a final file (multipart). */
export async function portalUpload(form: FormData) {
  const projectId = z.string().regex(/^[a-f0-9]{24}$/).parse(form.get("projectId"));
  const f = form.get("file");
  if (!(f instanceof File)) throw Error("Choose a file");
  const fid = await addFile(projectId, "studio", { name: f.name, data: new Uint8Array(await f.arrayBuffer()) }, "owner");
  projectEvent(projectId, "owner", "final file added", f.name);
  return { message: `${f.name} added. It stays hidden until you deliver.`, id: fid };
}
