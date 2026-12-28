"use client";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { PageHead } from "../ui";
import { useAsk } from "../dialog";
import { Chip, Pick, useProject, type Act, type Detail } from "./common";
import { Delivery, Files, Portal, Revisions } from "./project-tabs";

const tabs = [
  { key: "overview", label: "Overview" },
  { key: "checklists", label: "Checklists" },
  { key: "plan", label: "Milestones and approvals" },
  { key: "revisions", label: "Revisions" },
  { key: "files", label: "Files" },
  { key: "portal", label: "Client portal" },
  { key: "delivery", label: "Delivery" },
] as const;

export function ProjectView({ id }: { id: string }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const { data, error, busy, reload, act } = useProject(id);
  const tab = tabs.find((t) => t.key === params.get("tab"))?.key ?? "overview";
  if (error)
    return (
      <div className="st-page bl"><div className="st-error" role="alert"><strong>Could not load the project</strong><span>{error}</span><button type="button" onClick={() => void reload()}>Try again</button></div></div>
    );
  if (!data) return <div className="st-page bl"><div className="mg-skeleton" aria-hidden="true"><span /><span /></div></div>;
  const p = data.project;
  const go = (key: string) => router.replace(`${path}?tab=${key}`, { scroll: false });
  const badge = (k: string) => (k === "portal" && p.unread ? ` (${p.unread})` : k === "plan" && p.pending_approvals ? ` (${p.pending_approvals})` : k === "revisions" && p.open_revisions ? ` (${p.open_revisions})` : "");
  return (
    <div className="st-page bl pj">
      <Link href="/studio/projects" className="bl-back"><ArrowLeft size={15} aria-hidden="true" /> Projects</Link>
      <PageHead title={p.name} sub={<>For <Link href={`/studio/leads/${p.lead_id}`}>{p.lead_name}</Link> · <Chip value={p.status} /></>} />
      <div className="mg-tabs" role="group" aria-label="Project sections">
        {tabs.map((t) => (
          <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => go(t.key)}>{t.label}{badge(t.key)}</button>
        ))}
      </div>
      {tab === "overview" && <Overview d={data} act={act} busy={busy} />}
      {tab === "checklists" && <Checklists d={data} act={act} busy={busy} />}
      {tab === "plan" && <Plan d={data} act={act} busy={busy} />}
      {tab === "revisions" && <Revisions d={data} act={act} busy={busy} />}
      {tab === "files" && <Files d={data} act={act} busy={busy} reload={reload} />}
      {tab === "portal" && <Portal d={data} act={act} busy={busy} />}
      {tab === "delivery" && <Delivery d={data} act={act} busy={busy} />}
    </div>
  );
}

type Props = { d: Detail; act: Act; busy: boolean };

function Overview({ d, act, busy }: Props) {
  const p = d.project;
  const [name, setName] = useState(p.name);
  const [preview, setPreview] = useState(p.preview_url);
  const [cap, setCap] = useState(p.revision_cap);
  const [status, setStatus] = useState<"brief" | "active" | "review">(p.status === "delivered" || p.status === "closed" ? "review" : p.status);
  const [brief, setBrief] = useState<Record<string, string>>({ ...(p.brief as unknown as Record<string, string>) });
  const locked = p.status === "delivered" || p.status === "closed";
  return (
    <div className="bl-stack">
      <form className="mg-form" aria-label="Project details" onSubmit={(e) => (e.preventDefault(), void act({ op: "project-save", project: { name, preview_url: preview, revision_cap: cap, ...(locked ? {} : { status }) } }))}>
        <label>Project name<input value={name} maxLength={140} onChange={(e) => setName(e.target.value)} /></label>
        <label>Preview link shown to the client<input value={preview} maxLength={500} placeholder="https://" onChange={(e) => setPreview(e.target.value)} /><small className="bl-note">The staging or demo site. Clients see an “Open your preview” button.</small></label>
        <div className="mg-row">
          <label>Revision rounds included<input type="number" min={0} max={20} value={cap} onChange={(e) => setCap(Number(e.target.value))} /></label>
          <Pick label="Stage" value={status} disabled={locked} options={[{ value: "brief", label: "Collecting the brief" }, { value: "active", label: "In progress" }, { value: "review", label: "In review" }]} onChange={setStatus} />
        </div>
        <div className="mg-actions"><button type="submit" className="primary" disabled={busy}>Save details</button></div>
      </form>
      <form className="mg-form" aria-label="Project brief" onSubmit={(e) => (e.preventDefault(), void act({ op: "project-save", project: { brief } }))}>
        <h2 className="sq-title">Brief</h2>
        <p className="bl-note">The client can fill this in from their portal as well. Whatever is saved last wins.</p>
        {d.brief_fields.map((f) =>
          f.key === "deadline" ? (
            <label key={f.key}>{f.label}<input value={brief[f.key] ?? ""} maxLength={120} onChange={(e) => setBrief({ ...brief, [f.key]: e.target.value })} /></label>
          ) : (
            <label key={f.key}>{f.label}<textarea rows={2} maxLength={1500} value={brief[f.key] ?? ""} onChange={(e) => setBrief({ ...brief, [f.key]: e.target.value })} /><small className="bl-note">{f.hint}</small></label>
          ),
        )}
        <div className="mg-actions"><button type="submit" className="primary" disabled={busy}>Save brief</button></div>
      </form>
    </div>
  );
}

function ChecklistSection({ title, kind, d, act, busy, note }: Props & { title: string; kind: "asset" | "handover"; note: string }) {
  const ask = useAsk();
  const items = d.checklist.filter((i) => i.kind === kind);
  const [label, setLabel] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  return (
    <section className="mg-form" aria-label={title}>
      <h2 className="sq-title">{title}</h2>
      <p className="bl-note">{note}</p>
      <ul className="pj-list">
        {items.map((i) => {
          const files = d.files.filter((f) => f.checklist_id === i.id);
          return (
            <li key={i.id} className="pj-item">
              <div className="pj-head"><h3>{i.label}</h3><Chip value={i.status} /></div>
              {i.hint && <small className="bl-sub">{i.hint}</small>}
              {files.length > 0 && (
                <small className="bl-sub">
                  {files.map((f) => (
                    <a key={f.id} href={`/api/studio/portal/file?project=${d.project.id}&file=${f.id}`} style={{ marginRight: 10 }}>{f.name}</a>
                  ))}
                </small>
              )}
              <label>
                <span className="sr-only">Note for {i.label}</span>
                <input aria-label={`Note for ${i.label}`} placeholder={kind === "handover" ? "Note, never a password" : "Note"} maxLength={300} value={notes[i.id] ?? i.note} onChange={(e) => setNotes({ ...notes, [i.id]: e.target.value })} onBlur={() => notes[i.id] !== undefined && notes[i.id] !== i.note && void act({ op: "checklist-set", id: i.id, item: { note: notes[i.id] } })} />
              </label>
              <div className="pj-actions">
                {i.status !== "provided" && <button type="button" disabled={busy} onClick={() => void act({ op: "checklist-set", id: i.id, item: { status: "provided" } })}>{kind === "handover" ? "Mark handed over" : "Mark received"}</button>}
                {i.status !== "na" && <button type="button" disabled={busy} onClick={() => void act({ op: "checklist-set", id: i.id, item: { status: "na" } })}>Not needed</button>}
                {i.status !== "pending" && <button type="button" disabled={busy} onClick={() => void act({ op: "checklist-set", id: i.id, item: { status: "pending" } })}>Reset</button>}
                <button type="button" className="mg-danger" disabled={busy} onClick={async () => { if (await ask.confirm({ title: `Remove “${i.label}”?`, tone: "danger", confirm: "Remove" })) await act({ op: "checklist-delete", id: i.id }); }}>Remove</button>
              </div>
            </li>
          );
        })}
      </ul>
      <form className="bl-sub-form" aria-label={`Add to ${title}`} onSubmit={(e) => (e.preventDefault(), label.trim() && void act({ op: "checklist-add", item: { kind, label } }).then(() => setLabel("")))}>
        <label>New item<input value={label} maxLength={100} onChange={(e) => setLabel(e.target.value)} /></label>
        <button type="submit" disabled={busy || !label.trim()}>Add item</button>
      </form>
    </section>
  );
}
function Checklists(p: Props) {
  return (
    <div className="bl-stack">
      <ChecklistSection {...p} kind="asset" title="Files and details to collect" note="What the client provides. Uploads to an item mark it received. Domain access is a status only: ask for the registrar or DNS login through a safe channel, never in the portal." />
      <ChecklistSection {...p} kind="handover" title="Handover checklist" note="Tick items as you hand them over. Studio stores only a “handed over” status: passwords, keys and tokens are refused if typed into a note." />
    </div>
  );
}

function Plan({ d, act, busy }: Props) {
  const ask = useAsk();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [at, setAt] = useState("");
  const [detail, setDetail] = useState("");
  return (
    <div className="bl-stack">
      <section className="mg-form" aria-label="Milestones">
        <h2 className="sq-title">Milestones</h2>
        <p className="bl-note">Progress in the client portal is the share of milestones that are done.</p>
        <ul className="pj-list">
          {d.milestones.map((m) => (
            <li key={m.id} className="pj-item">
              <div className="pj-head">
                <label className="mg-check"><input type="checkbox" checked={!!m.done_at} disabled={busy} onChange={(e) => void act({ op: "milestone-set", id: m.id, milestone: { done: e.target.checked } })} /><span>{m.title}</span></label>
                <span>
                  <input type="date" aria-label={`Due date for ${m.title}`} value={m.due_date ?? ""} disabled={busy} onChange={(e) => void act({ op: "milestone-set", id: m.id, milestone: { due_date: e.target.value || null } })} />
                  <button type="button" className="mg-danger" disabled={busy} onClick={async () => { if (await ask.confirm({ title: `Remove “${m.title}”?`, tone: "danger", confirm: "Remove" })) await act({ op: "milestone-delete", id: m.id }); }}>Remove</button>
                </span>
              </div>
            </li>
          ))}
        </ul>
        <form className="bl-sub-form" aria-label="Add a milestone" onSubmit={(e) => (e.preventDefault(), title.trim() && void act({ op: "milestone-add", milestone: { title, due_date: due || null } }).then(() => (setTitle(""), setDue(""))))}>
          <label>New milestone<input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>Due<input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
          <button type="submit" disabled={busy || !title.trim()}>Add milestone</button>
        </form>
      </section>
      <section className="mg-form" aria-label="Approvals">
        <h2 className="sq-title">Approvals</h2>
        <p className="bl-note">Ask the client to sign off on a design or the launch. They answer from the portal with their name. Asking for changes uses one of their revision rounds.</p>
        <ul className="pj-list">
          {d.approvals.length === 0 && <li className="bl-note">No approvals requested yet.</li>}
          {d.approvals.map((a) => (
            <li key={a.id} className="pj-item">
              <div className="pj-head"><h3>{a.title}</h3><Chip value={a.status} /></div>
              {a.detail && <small className="bl-sub">{a.detail}</small>}
              {a.status !== "pending" && <small className="bl-sub">{a.decided_name} · {a.decided_at?.slice(0, 10)}{a.comment ? ` · ${a.comment}` : ""}</small>}
              {a.status === "pending" && <div className="pj-actions"><button type="button" className="mg-danger" disabled={busy} onClick={() => void act({ op: "approval-delete", id: a.id })}>Withdraw request</button></div>}
            </li>
          ))}
        </ul>
        <form className="bl-sub-form" aria-label="Request an approval" onSubmit={(e) => (e.preventDefault(), at.trim() && void act({ op: "approval-request", approval: { title: at, detail } }).then(() => (setAt(""), setDetail(""))))}>
          <label>What needs approval<input value={at} maxLength={120} onChange={(e) => setAt(e.target.value)} /></label>
          <label>Details (optional)<input value={detail} maxLength={1000} onChange={(e) => setDetail(e.target.value)} /></label>
          <button type="submit" disabled={busy || !at.trim()}>Request approval</button>
        </form>
      </section>
    </div>
  );
}
