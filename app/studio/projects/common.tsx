"use client";
import { useCallback, useEffect, useState } from "react";
import type { Project, ChecklistItem, Milestone, Revision, Approval, Message } from "../../../lib/studio/portal/projects";
import type { Gate, Testimonial, Referral } from "../../../lib/studio/portal/delivery";
import type { PortalLink } from "../../../lib/studio/portal/links";
import type { PortalSettings } from "../../../lib/studio/portal/settings";
import { post } from "../client";
import { useToast } from "../toast";
import { Select } from "../select";
import "../billing/billing.css";
import "./projects.css";

export const api = "/api/studio/portal";
export async function load<T>(qs: string): Promise<T> {
  const r = await fetch(`${api}?${qs}`, { cache: "no-store" });
  let body: unknown;
  try {
    body = await r.json();
  } catch {
    throw Error("Refresh and sign in again");
  }
  if (!r.ok) throw Error((body as { error?: string }).error || "Could not load");
  return body as T;
}
export const changed = () => window.dispatchEvent(new Event("studio:changed"));
export const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "—");

export type PSummary = Project & { lead_name: string; progress: number; unread: number; pending_approvals: number; open_revisions: number };
export type Detail = {
  project: PSummary;
  brief_fields: { key: string; label: string; hint: string }[];
  checklist: ChecklistItem[];
  milestones: Milestone[];
  files: { id: string; direction: "client" | "studio"; name: string; mime: string; size: number; created_at: string; released_at: string | null; checklist_id: string | null }[];
  revisions: Revision[];
  usage: { used: number; cap: number; left: number };
  approvals: Approval[];
  messages: Message[];
  links: (PortalLink & { state: "active" | "expired" | "revoked" })[];
  events: { ts: string; actor: string; action: string; detail: string }[];
  gate: Gate;
  invoices: { id: string; number: string | null; label: string; status: string; total_minor: number; balance_minor: number; currency: string }[];
  testimonial: Testimonial | null;
  referrals: Referral[];
  settings: PortalSettings;
};

const labels: Record<string, string> = { brief: "Brief", active: "In progress", review: "In review", delivered: "Delivered", closed: "Closed", requested: "Requested", in_progress: "In progress", done: "Done", declined: "Declined", pending: "Waiting", approved: "Approved", changes: "Changes asked", provided: "Provided", na: "Not needed", active_link: "Active", expired: "Expired", revoked: "Revoked", received: "Received" };
const tone: Record<string, string> = { delivered: "paid", done: "paid", approved: "paid", provided: "paid", received: "paid", declined: "void", revoked: "void", expired: "void", closed: "void", changes: "overdue", active: "sent", review: "sent", requested: "sent", in_progress: "sent" };
export function Chip({ value, text }: { value: string; text?: string }) {
  return (
    <span className="bl-status" data-status={tone[value] ?? "draft"}>
      {text ?? labels[value] ?? value}
    </span>
  );
}

export function Pick<T extends string>({ label, value, options, onChange, disabled }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div className="bl-pick">
      <span className="bl-pick-label">{label}</span>
      <Select label={label} valueInName fixed disabled={disabled} options={options} value={[value]} onChange={([v]) => onChange(v as T)} />
    </div>
  );
}

/** Loads one project and offers `act`, which posts an owner action, toasts the answer and refreshes. */
export function useProject(id: string) {
  const toast = useToast();
  const [data, setData] = useState<Detail>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const reload = useCallback(
    () =>
      load<Detail>(`project=${id}`)
        .then((d) => (setData(d), setError("")))
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load")),
    [id],
  );
  useEffect(() => void reload(), [reload]);
  const act = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true);
      try {
        const r = await post<{ message: string; link?: string; id?: string }>(api, { projectId: id, ...body });
        toast(r.message);
        changed();
        await reload();
        return r;
      } catch (e) {
        toast(e instanceof Error ? e.message : "That did not work", { tone: "error" });
      } finally {
        setBusy(false);
      }
    },
    [id, reload, toast],
  );
  return { data, error, busy, reload, act };
}
export type Act = ReturnType<typeof useProject>["act"];
