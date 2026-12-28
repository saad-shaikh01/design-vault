"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReadonlyURLSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { FilePlus2, Plus, Receipt, Search } from "lucide-react";
import type { Proposal } from "../../../lib/studio/billing/proposals";
import type { Invoice } from "../../../lib/studio/billing/invoices";
import type { Pkg } from "../../../lib/studio/billing/packages";
import { formatMoney } from "../../../lib/studio/billing/money";
import { post } from "../client";
import { useToast } from "../toast";
import { Empty } from "../ui";
import { api, changed, day, load, MoneyField, Status } from "./common";

type P = Omit<Proposal, "token"> & { lead_name: string; link: string };
type I = Omit<Invoice, "token"> & { lead_name: string; link: string };
type LeadHit = { id: string; name: string; city: string; stage: string };

/** Type-ahead lead picker: a text box with a listbox of matches (arrow keys, Enter, Escape). */
function LeadPicker({ value, onPick }: { value?: LeadHit; onPick: (l: LeadHit | undefined) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<LeadHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    let live = true;
    const t = setTimeout(() => {
      load<{ leads: LeadHit[] }>(`leads=${encodeURIComponent(q)}`)
        .then((d) => live && (setHits(d.leads), setActive(0)))
        .catch(() => live && setHits([]));
    }, 120);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const pick = (l: LeadHit) => {
    onPick(l);
    setOpen(false);
    setQ("");
  };
  return (
    <div className="bl-picker" ref={box}>
      <label>
        Lead
        <span className="bl-search">
          <Search size={15} aria-hidden="true" />
          <input
            role="combobox"
            aria-expanded={open}
            aria-controls={id}
            aria-autocomplete="list"
            aria-activedescendant={open && hits[active] ? `${id}-${active}` : undefined}
            placeholder={value ? value.name : "Search your leads by name"}
            value={q}
            onFocus={() => setOpen(true)}
            onChange={(e) => (setQ(e.target.value), setOpen(true))}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setOpen(true);
                setActive((a) => Math.min(hits.length - 1, a + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              } else if (e.key === "Enter" && open && hits[active]) {
                e.preventDefault();
                pick(hits[active]);
              } else if (e.key === "Escape" && open) {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
              }
            }}
          />
        </span>
      </label>
      {value && (
        <p className="bl-chosen">
          Selected: <strong>{value.name}</strong> {value.city && `· ${value.city}`}{" "}
          <button type="button" className="bl-link" onClick={() => onPick(undefined)}>Change</button>
        </p>
      )}
      {open && (
        <ul id={id} role="listbox" aria-label="Matching leads" className="bl-hits">
          {hits.length === 0 && <li className="bl-none" role="presentation">No leads match</li>}
          {hits.map((h, i) => (
            <li key={h.id} id={`${id}-${i}`} role="option" aria-selected={i === active} data-active={i === active} onPointerDown={(e) => (e.preventDefault(), pick(h))}>
              {h.name} <small>{h.city} · {h.stage}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const proposalFilters = [
  { value: "", label: "All" }, { value: "draft", label: "Drafts" }, { value: "sent", label: "Sent" }, { value: "viewed", label: "Viewed" },
  { value: "accepted", label: "Accepted" }, { value: "declined", label: "Declined" }, { value: "expired", label: "Expired" },
];
export function Proposals({ params }: { params: ReadonlyURLSearchParams }) {
  const router = useRouter();
  const toast = useToast();
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<P[]>();
  const [packages, setPackages] = useState<Pkg[]>([]);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(params.get("new") === "1");
  const [lead, setLead] = useState<LeadHit | undefined>(
    params.get("lead") ? { id: params.get("lead")!, name: params.get("leadName") ?? "Selected lead", city: "", stage: "" } : undefined,
  );
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => {
    load<{ proposals: P[] }>(`view=proposals${status ? `&status=${status}` : ""}`)
      .then((d) => (setRows(d.proposals), setError("")))
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, [status]);
  useEffect(reload, [reload]);
  useEffect(() => {
    load<{ packages: Pkg[] }>("view=packages").then((d) => setPackages(d.packages.filter((p) => p.active))).catch(() => {});
  }, []);
  const create = async () => {
    if (!lead) return toast("Choose a lead first", { tone: "error" });
    setBusy(true);
    try {
      const r = await post<{ id: string }>(api, { op: "proposal-create", leadId: lead.id, packageIds: chosen });
      changed();
      router.push(`/studio/billing/proposals/${r.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not create the proposal", { tone: "error" });
      setBusy(false);
    }
  };
  return (
    <div className="bl-stack">
      <div className="mg-bar">
        <div className="mg-tabs" role="group" aria-label="Filter by status" style={{ margin: 0 }}>
          {proposalFilters.map((f) => (
            <button key={f.value} type="button" aria-pressed={status === f.value} onClick={() => setStatus(f.value)}>{f.label}</button>
          ))}
        </div>
        <span className="mg-grow" />
        <button type="button" className="lv-button" aria-expanded={creating} onClick={() => setCreating((v) => !v)}>
          <Plus size={15} aria-hidden="true" /> New proposal
        </button>
      </div>
      {creating && (
        <form className="mg-form bl-new" aria-label="New proposal" onSubmit={(e) => (e.preventDefault(), void create())}>
          <LeadPicker value={lead} onPick={setLead} />
          <fieldset className="bl-pk">
            <legend>Packages to include (you can change everything afterwards)</legend>
            {packages.length === 0 && <p className="bl-note">No packages yet. <Link href="/studio/billing?tab=packages">Create packages</Link> or start empty and add custom lines.</p>}
            {packages.map((p) => (
              <label key={p.id} className="mg-check">
                <input type="checkbox" checked={chosen.includes(p.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, p.id] : chosen.filter((x) => x !== p.id))} />
                <span>{p.name} · {formatMoney(p.price_minor, p.currency)}{p.interval ? " / month" : ""}</span>
              </label>
            ))}
          </fieldset>
          <div className="mg-actions">
            <button type="submit" className="primary" disabled={busy || !lead}>Create draft</button>
            <button type="button" onClick={() => setCreating(false)}>Cancel</button>
          </div>
        </form>
      )}
      {error ? (
        <div className="st-error" role="alert"><strong>Could not load proposals</strong><span>{error}</span><button type="button" onClick={reload}>Try again</button></div>
      ) : !rows ? (
        <div className="mg-skeleton" aria-hidden="true"><span /><span /></div>
      ) : rows.length === 0 ? (
        <Empty icon={<FilePlus2 size={20} aria-hidden="true" />} title="No proposals here">Create one from a lead. It stays private until you send the link.</Empty>
      ) : (
        <table className="mg-table bl-table">
          <caption className="sr-only">Proposals</caption>
          <thead><tr><th scope="col">Proposal</th><th scope="col">Status</th><th scope="col" className="r">Total</th><th scope="col">Valid until</th></tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td><Link href={`/studio/billing/proposals/${p.id}`}>{p.title || "Untitled"}</Link><small className="bl-sub">{p.lead_name}</small></td>
                <td><Status value={p.status} /></td>
                <td className="r">{formatMoney(p.total_minor, p.currency)}{p.monthly_minor ? <small className="bl-sub">+ {formatMoney(p.monthly_minor, p.currency)}/mo</small> : null}</td>
                <td>{day(p.valid_until)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const invoiceFilters = [
  { value: "", label: "All" }, { value: "draft", label: "Drafts" }, { value: "issued", label: "Issued" }, { value: "partial", label: "Part paid" },
  { value: "paid", label: "Paid" }, { value: "void", label: "Void" },
];
export function Invoices({ params }: { params: ReadonlyURLSearchParams }) {
  const router = useRouter();
  const toast = useToast();
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<I[]>();
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(params.get("new") === "1");
  const [lead, setLead] = useState<LeadHit>();
  const [desc, setDesc] = useState("");
  const [amount, setAmount] = useState(0);
  const [cur, setCur] = useState("USD");
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => {
    load<{ invoices: I[]; settings: { currency: string } }>(`view=invoices${status ? `&status=${status}` : ""}`)
      .then((d) => (setRows(d.invoices), setCur(d.settings.currency), setError("")))
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, [status]);
  useEffect(reload, [reload]);
  const create = async () => {
    if (!lead) return toast("Choose a lead first", { tone: "error" });
    setBusy(true);
    try {
      const r = await post<{ id: string }>(api, { op: "invoice-create", leadId: lead.id, label: desc || "Invoice", currency: cur, lines: [{ description: desc || "Work", qty: 1, unit_minor: amount }] });
      changed();
      router.push(`/studio/billing/invoices/${r.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not create the invoice", { tone: "error" });
      setBusy(false);
    }
  };
  return (
    <div className="bl-stack">
      <div className="mg-bar">
        <div className="mg-tabs" role="group" aria-label="Filter by status" style={{ margin: 0 }}>
          {invoiceFilters.map((f) => (
            <button key={f.value} type="button" aria-pressed={status === f.value} onClick={() => setStatus(f.value)}>{f.label}</button>
          ))}
        </div>
        <span className="mg-grow" />
        <button type="button" className="lv-button" aria-expanded={creating} onClick={() => setCreating((v) => !v)}>
          <Plus size={15} aria-hidden="true" /> New invoice
        </button>
      </div>
      {creating && (
        <form className="mg-form bl-new" aria-label="New invoice" onSubmit={(e) => (e.preventDefault(), void create())}>
          <p className="bl-note">For extra work or one-off fees. Project invoices are created for you when a proposal is accepted.</p>
          <LeadPicker value={lead} onPick={setLead} />
          <label>Description<input value={desc} maxLength={200} placeholder="Extra landing page" onChange={(e) => setDesc(e.target.value)} /></label>
          <MoneyField label={`Amount (${cur})`} minor={amount} currency={cur} onChange={setAmount} />
          <div className="mg-actions">
            <button type="submit" className="primary" disabled={busy || !lead || amount <= 0}>Create draft</button>
            <button type="button" onClick={() => setCreating(false)}>Cancel</button>
          </div>
        </form>
      )}
      {error ? (
        <div className="st-error" role="alert"><strong>Could not load invoices</strong><span>{error}</span><button type="button" onClick={reload}>Try again</button></div>
      ) : !rows ? (
        <div className="mg-skeleton" aria-hidden="true"><span /><span /></div>
      ) : rows.length === 0 ? (
        <Empty icon={<Receipt size={20} aria-hidden="true" />} title="No invoices here">Accepted proposals create draft invoices you can review and issue.</Empty>
      ) : (
        <table className="mg-table bl-table">
          <caption className="sr-only">Invoices</caption>
          <thead><tr><th scope="col">Invoice</th><th scope="col">Status</th><th scope="col" className="r">Total</th><th scope="col" className="r">Balance</th><th scope="col">Due</th></tr></thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.id}>
                <td><Link href={`/studio/billing/invoices/${i.id}`}>{i.number ?? "Draft"} · {i.label}</Link><small className="bl-sub">{i.lead_name}</small></td>
                <td><Status value={i.status} overdue={i.overdue} /></td>
                <td className="r">{formatMoney(i.total_minor, i.currency)}</td>
                <td className="r">{i.status === "void" ? "—" : formatMoney(i.balance_minor, i.currency)}</td>
                <td>{i.due_date ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
