"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { Copy, ExternalLink, Upload } from "lucide-react";
import { formatMoney } from "../../../lib/studio/billing/money";
import { UPLOAD_EXTENSIONS as ALLOWED_EXTENSIONS } from "../../../lib/studio/portal/extensions";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import { changed, Chip, day, Pick, type Act, type Detail } from "./common";

type Props = { d: Detail; act: Act; busy: boolean };
const kb = (n: number) => (n >= 1_048_576 ? (n / 1_048_576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");

export function Revisions({ d, act, busy }: Props) {
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const u = d.usage;
  return (
    <div className="bl-stack">
      <section className="mg-form" aria-label="Revision rounds">
        <h2 className="sq-title">Revision rounds</h2>
        <p className="bl-note" data-ok={u.left > 0}>
          <strong>{u.used} of {u.cap} used</strong> · {u.left} left. Requests the client sends count; entries you log yourself and declined requests do not. When the allowance is used up, the portal asks the client to message you for an extra round. Raise the limit on the Overview tab to grant one.
        </p>
        <ul className="pj-list">
          {d.revisions.length === 0 && <li className="bl-note">No revision requests yet.</li>}
          {d.revisions.map((r) => (
            <li key={r.id} className="pj-item">
              <div className="pj-head">
                <h3>#{r.seq} {r.title} <small className="bl-sub" style={{ display: "inline" }}>{r.source === "client" ? "from client" : "logged by you"} · {day(r.created_at)}</small></h3>
                <Pick label={`Status of revision ${r.seq}`} value={r.status} disabled={busy} options={[{ value: "requested", label: "Requested" }, { value: "in_progress", label: "In progress" }, { value: "done", label: "Done" }, { value: "declined", label: "Declined" }]} onChange={(s) => void act({ op: "revision-status", id: r.id, status: s })} />
              </div>
              {r.detail && <small className="bl-sub">{r.detail}</small>}
            </li>
          ))}
        </ul>
        <form className="bl-sub-form" aria-label="Log a revision" onSubmit={(e) => (e.preventDefault(), title.trim() && void act({ op: "revision-add", revision: { title, detail } }).then(() => (setTitle(""), setDetail(""))))}>
          <label>Log a change you are making<input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>Details<input value={detail} maxLength={2000} onChange={(e) => setDetail(e.target.value)} /></label>
          <button type="submit" disabled={busy || !title.trim()}>Log revision</button>
        </form>
      </section>
    </div>
  );
}

export function Files({ d, act, busy, reload }: Props & { reload: () => Promise<unknown> }) {
  const toast = useToast();
  const ask = useAsk();
  const input = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);
  const mine = d.files.filter((f) => f.direction === "client");
  const final = d.files.filter((f) => f.direction === "studio");
  const dl = (id: string) => `/api/studio/portal/file?project=${d.project.id}&file=${id}`;
  const upload = async (file: File) => {
    setSending(true);
    try {
      const fd = new FormData();
      fd.set("projectId", d.project.id);
      fd.set("file", file);
      const r = await fetch("/api/studio/portal/upload", { method: "POST", body: fd });
      const body = (await r.json()) as { message?: string; error?: string };
      if (!r.ok) throw Error(body.error || "Upload failed");
      toast(body.message ?? "File added");
      changed();
      await reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Upload failed", { tone: "error" });
    } finally {
      setSending(false);
      if (input.current) input.current.value = "";
    }
  };
  const remove = async (id: string, name: string) => {
    if (await ask.confirm({ title: `Delete “${name}”?`, body: "The file is removed from storage and from the client's portal.", tone: "danger", confirm: "Delete file" })) await act({ op: "file-delete", id });
  };
  return (
    <div className="bl-stack">
      <section className="mg-form" aria-label="Final files">
        <h2 className="sq-title">Final files to deliver</h2>
        <p className="bl-note">Upload the finished site or assets here. Files stay hidden from the client until you deliver, which needs the project invoices paid.</p>
        <ul className="pj-list">
          {final.length === 0 && <li className="bl-note">No final files yet.</li>}
          {final.map((f) => (
            <li key={f.id} className="pj-item">
              <div className="pj-head">
                <span><a href={dl(f.id)}>{f.name}</a> <small className="bl-sub" style={{ display: "inline" }}>{kb(f.size)}</small></span>
                <span><Chip value={f.released_at ? "delivered" : "pending"} text={f.released_at ? "Visible to client" : "Held"} /> <button type="button" className="mg-danger" disabled={busy} onClick={() => void remove(f.id, f.name)}>Delete</button></span>
              </div>
            </li>
          ))}
        </ul>
        <div className="bl-sub-form">
          <label>Add a final file<input ref={input} type="file" accept={ALLOWED_EXTENSIONS.map((e) => "." + e).join(",")} disabled={sending} onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} /></label>
          <small className="bl-note"><Upload size={12} aria-hidden="true" /> Up to {d.settings.maxUploadMb} MB each. Allowed: {ALLOWED_EXTENSIONS.join(", ")}. Put large sites in a .zip.</small>
        </div>
      </section>
      <section className="mg-form" aria-label="Files from the client">
        <h2 className="sq-title">Files from the client</h2>
        <ul className="pj-list">
          {mine.length === 0 && <li className="bl-note">Nothing uploaded yet.</li>}
          {mine.map((f) => (
            <li key={f.id} className="pj-item">
              <div className="pj-head">
                <span><a href={dl(f.id)}>{f.name}</a> <small className="bl-sub" style={{ display: "inline" }}>{kb(f.size)} · {day(f.created_at)}{f.checklist_id ? ` · ${d.checklist.find((c) => c.id === f.checklist_id)?.label ?? ""}` : ""}</small></span>
                <button type="button" className="mg-danger" disabled={busy} onClick={() => void remove(f.id, f.name)}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function Portal({ d, act, busy }: Props) {
  const toast = useToast();
  const ask = useAsk();
  const [label, setLabel] = useState("");
  const [days, setDays] = useState(d.settings.linkDays);
  const [fresh, setFresh] = useState("");
  const [body, setBody] = useState("");
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast("Link copied");
    } catch {
      toast("Copy the link from the box", { tone: "error" });
    }
  };
  const closed = d.project.status === "closed";
  return (
    <div className="bl-stack">
      <section className="mg-form" aria-label="Portal links">
        <h2 className="sq-title">Client portal links</h2>
        <p className="bl-note">A portal link opens one private page for this project only. It cannot be recovered after you leave this screen, so copy it when you create it, or make a new one. Nothing is emailed: you send the link yourself.</p>
        {fresh && (
          <div className="bl-share" role="status">
            <label>New link (shown once)<input readOnly value={fresh} onFocus={(e) => e.currentTarget.select()} /></label>
            <div className="mg-actions">
              <button type="button" onClick={() => void copy(fresh)}><Copy size={14} aria-hidden="true" /> Copy link</button>
              <a className="mg-link" href={fresh} target="_blank" rel="noreferrer"><ExternalLink size={14} aria-hidden="true" /> Open client view</a>
            </div>
          </div>
        )}
        <ul className="pj-list">
          {d.links.length === 0 && <li className="bl-note">No links yet.</li>}
          {d.links.map((l) => (
            <li key={l.id} className="pj-item">
              <div className="pj-head">
                <h3>{l.label || "Portal link"} <Chip value={l.state === "active" ? "active" : l.state} text={l.state === "active" ? "Active" : l.state === "expired" ? "Expired" : "Revoked"} /></h3>
                <small className="bl-sub">Expires {day(l.expires_at)} · opened {l.opens}× {l.last_opened_at ? `· last ${day(l.last_opened_at)}` : ""}</small>
              </div>
              {l.state !== "revoked" && (
                <div className="pj-actions">
                  <button type="button" disabled={busy} onClick={() => void act({ op: "link-extend", id: l.id, days: d.settings.linkDays })}>Extend {d.settings.linkDays} days</button>
                  <button type="button" className="mg-danger" disabled={busy} onClick={async () => { if (await ask.confirm({ title: "Revoke this link?", body: "The client can no longer open the portal with it. This takes effect immediately.", tone: "danger", confirm: "Revoke link" })) await act({ op: "link-revoke", id: l.id }); }}>Revoke</button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {!closed && (
          <form className="bl-sub-form" aria-label="Create a portal link" onSubmit={(e) => (e.preventDefault(), void act({ op: "link-create", label, days }).then((r) => r?.link && (setFresh(r.link), setLabel(""))))}>
            <label>Label (who it is for)<input value={label} maxLength={80} placeholder="Dr Jones" onChange={(e) => setLabel(e.target.value)} /></label>
            <label>Valid for (days)<input type="number" min={1} max={365} value={days} onChange={(e) => setDays(Number(e.target.value))} /></label>
            <button type="submit" className="primary" disabled={busy}>Create link</button>
          </form>
        )}
      </section>
      <section className="mg-form" aria-label="Messages">
        <h2 className="sq-title">Messages</h2>
        <div className="pj-msgs" role="log" aria-label="Message history">
          {d.messages.length === 0 && <p className="bl-note">No messages yet.</p>}
          {d.messages.map((m) => (
            <div key={m.id} className="pj-msg" data-from={m.sender}>
              <small>{m.sender === "client" ? "Client" : "You"} · {day(m.created_at)}{m.sender === "client" && !m.read_at ? " · new" : ""}</small>
              {m.body}
            </div>
          ))}
        </div>
        {d.project.unread > 0 && <div className="mg-actions"><button type="button" disabled={busy} onClick={() => void act({ op: "messages-read" })}>Mark all as read</button></div>}
        <form className="bl-sub-form" aria-label="Reply" onSubmit={(e) => (e.preventDefault(), body.trim() && void act({ op: "message-send", body }).then(() => setBody("")))}>
          <label>Reply in the portal<textarea rows={2} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} /></label>
          <button type="submit" disabled={busy || !body.trim()}>Send reply</button>
        </form>
      </section>
    </div>
  );
}

export function Delivery({ d, act, busy }: Props) {
  const ask = useAsk();
  const p = d.project;
  const finals = d.files.filter((f) => f.direction === "studio");
  const delivered = p.status === "delivered";
  const closed = p.status === "closed";
  const canDeliver = d.gate.ok && finals.length > 0 && !delivered && !closed;
  return (
    <div className="bl-stack">
      <section className="mg-form" aria-labelledby="pj-gate">
        <h2 id="pj-gate" className="sq-title">Payment check</h2>
        <div className="pj-gate" data-ok={d.gate.ok} role="status">
          <strong>{d.gate.ok ? "Ready: every project invoice is settled" : "Delivery is blocked"}</strong>
          <span>{d.gate.reason}</span>
          {finals.length === 0 && !delivered && <span>No final files yet: add them on the Files tab.</span>}
        </div>
        <ul className="pj-list">
          {d.invoices.map((i) => (
            <li key={i.id} className="pj-item">
              <div className="pj-head">
                <Link href={`/studio/billing/invoices/${i.id}`}>{i.number ?? "Draft"} · {i.label}</Link>
                <span>{formatMoney(i.total_minor, i.currency)} · {i.balance_minor > 0 ? `${formatMoney(i.balance_minor, i.currency)} due` : "settled"}</span>
              </div>
            </li>
          ))}
        </ul>
        <p className="bl-note">Final files are released only when the project has an issued invoice and every project invoice is paid in full or fully credited. Monthly maintenance invoices do not block delivery. To unlock, record the payment or issue a credit note in Billing.</p>
        <div className="mg-actions">
          {!delivered && !closed && (
            <button type="button" className="primary" disabled={busy || !canDeliver} onClick={async () => { if (await ask.confirm({ title: "Deliver this project?", body: `${finals.length} final file${finals.length === 1 ? "" : "s"} become downloadable in the client's portal, the lead moves to Delivered and a testimonial request opens.`, confirm: "Deliver now" })) await act({ op: "deliver" }); }}>Deliver project</button>
          )}
          {delivered && <button type="button" disabled={busy} onClick={async () => { if (await ask.confirm({ title: "Withdraw delivery?", body: "Final files are hidden from the client again.", tone: "danger", confirm: "Withdraw" })) await act({ op: "undeliver" }); }}>Withdraw delivery</button>}
          {delivered && <button type="button" className="mg-danger" disabled={busy} onClick={async () => { if (await ask.confirm({ title: "Close this project?", body: "Every portal link for it is revoked and the portal stops opening.", tone: "danger", confirm: "Close project" })) await act({ op: "close" }); }}>Close project</button>}
        </div>
      </section>
      <HandoverSummary d={d} />
      {(delivered || closed) && <After d={d} act={act} busy={busy} />}
      <section className="mg-form" aria-label="Activity">
        <h2 className="sq-title">Activity</h2>
        <ul className="bl-hist">
          {d.events.map((e, i) => (
            <li key={i}><time>{e.ts.slice(0, 16).replace("T", " ")}</time> {e.actor} · {e.action}{e.detail ? ` · ${e.detail}` : ""}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function HandoverSummary({ d }: { d: Detail }) {
  const h = d.checklist.filter((i) => i.kind === "handover");
  const done = h.filter((i) => i.status !== "pending").length;
  return (
    <section className="mg-form" aria-label="Handover">
      <h2 className="sq-title">Handover</h2>
      <p className="bl-note">{done} of {h.length} handover items done. <Link href="?tab=checklists">Open the checklist</Link>. Credentials are never stored here, only the status.</p>
    </section>
  );
}

function After({ d, act, busy }: Props) {
  const t = d.testimonial;
  const [url, setUrl] = useState(t?.review_url ?? "");
  return (
    <>
      <section className="mg-form" aria-label="Testimonial">
        <h2 className="sq-title">Testimonial and review</h2>
        {t?.status === "received" ? (
          <p className="bl-note"><strong>{t.author}</strong> wrote: “{t.text}” {t.may_publish ? "(may be published with their name)" : "(not for publication)"}</p>
        ) : (
          <p className="bl-note">The client sees a testimonial form and review button in the portal. Waiting for a reply.</p>
        )}
        <form className="bl-sub-form" aria-label="Review link" onSubmit={(e) => (e.preventDefault(), void act({ op: "testimonial", testimonial: { reviewUrl: url } }))}>
          <label>Public review link for this client<input value={url} maxLength={500} placeholder="https://" onChange={(e) => setUrl(e.target.value)} /></label>
          <button type="submit" disabled={busy}>Save link</button>
        </form>
      </section>
      <section className="mg-form" aria-label="Referrals">
        <h2 className="sq-title">Referrals</h2>
        <ul className="pj-list">
          {d.referrals.length === 0 && <li className="bl-note">No referrals yet. The client can introduce someone from their portal.</li>}
          {d.referrals.map((r) => (
            <li key={r.id} className="pj-item">
              <div className="pj-head">
                <h3>{r.name}{r.business ? ` · ${r.business}` : ""}</h3>
                <Chip value={r.status === "added" ? "done" : r.status === "dismissed" ? "declined" : "requested"} text={r.status === "added" ? "Added as lead" : r.status === "dismissed" ? "Dismissed" : "New"} />
              </div>
              <small className="bl-sub">{r.contact}{r.note ? ` · ${r.note}` : ""}</small>
              {r.status === "pending" && (
                <div className="pj-actions">
                  <button type="button" className="primary" disabled={busy} onClick={() => void act({ op: "referral-add", id: r.id })}>Add as lead</button>
                  <button type="button" disabled={busy} onClick={() => void act({ op: "referral-dismiss", id: r.id })}>Dismiss</button>
                </div>
              )}
              {r.lead_id && <Link href={`/studio/leads/${r.lead_id}`}>Open the new lead</Link>}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
