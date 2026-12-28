"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Copy, ExternalLink, FileDown } from "lucide-react";
import type { Proposal } from "../../../lib/studio/billing/proposals";
import type { Invoice } from "../../../lib/studio/billing/invoices";
import type { Pkg } from "../../../lib/studio/billing/packages";
import { CONTRACT_NOTICE } from "../../../lib/studio/billing/notice";
import { formatMoney, percentText, totals, type Discount } from "../../../lib/studio/billing/money";
import { post } from "../client";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import { PageHead } from "../ui";
import { api, changed, day, load, MoneyField, PercentField, Pick, Status } from "./common";
import { LinesEditor } from "./lines";

type P = Omit<Proposal, "token"> & { lead_name: string; link: string };
type I = Omit<Invoice, "token"> & { link: string };
type Data = {
  proposal: P;
  events: { ts: string; action: string; detail: string }[];
  invoices: I[];
  packages: Pkg[];
};

export function ProposalEditor({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const ask = useAsk();
  const [data, setData] = useState<Data>();
  const [p, setP] = useState<P>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const reload = useCallback(
    () =>
      load<Data>(`proposal=${id}`)
        .then((d) => (setData(d), setP(d.proposal), setError("")))
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load")),
    [id],
  );
  useEffect(() => void reload(), [reload]);
  const calc = useMemo(() => {
    if (!p) return undefined;
    try {
      const lines = p.lines;
      const d: Discount = p.discount.kind === "percent" ? { kind: "percent", bps: p.discount.value } : p.discount.kind === "fixed" ? { kind: "fixed", minor: p.discount.value } : { kind: "none" };
      const once = totals(lines.filter((l) => !l.interval), d, p.tax_bps, p.tax_inclusive);
      const month = totals(lines.filter((l) => l.interval), { kind: "none" }, p.tax_bps, p.tax_inclusive);
      return { ...once, monthly: month.total, error: "" };
    } catch (e) {
      return { subtotal: 0, discount: 0, net: 0, tax: 0, total: 0, monthly: 0, error: e instanceof Error ? e.message : "Check the amounts" };
    }
  }, [p]);
  if (error)
    return (
      <div className="st-page bl"><div className="st-error" role="alert"><strong>Could not load the proposal</strong><span>{error}</span><button type="button" onClick={() => void reload()}>Try again</button></div></div>
    );
  if (!p || !data || !calc)
    return <div className="st-page bl"><div className="mg-skeleton" aria-hidden="true"><span /><span /></div></div>;
  const draft = p.status === "draft";
  const set = (patch: Partial<P>) => setP({ ...p, ...patch });
  const act = async (body: Record<string, unknown>, after?: (r: { message: string; link?: string; id?: string }) => void | Promise<void>) => {
    setBusy(true);
    try {
      const r = await post<{ message: string; link?: string; id?: string }>(api, body);
      toast(r.message);
      changed();
      await after?.(r);
      await reload();
      return r;
    } catch (e) {
      toast(e instanceof Error ? e.message : "That did not work", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  const payload = () => ({
    title: p.title, currency: p.currency, lines: p.lines.map((l) => ({ ...l })), discount: p.discount.kind === "none" ? { kind: "none" } : p.discount,
    tax_bps: p.tax_bps, tax_label: p.tax_label, tax_inclusive: p.tax_inclusive, scope: p.scope, timeline: p.timeline, terms: p.terms,
    contract_text: p.contract_text, milestones: p.milestones, valid_days: p.valid_days,
  });
  const save = () => act({ op: "proposal-save", id, proposal: payload() });
  const copy = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      toast("Link copied");
    } catch {
      toast("Copy the link from the box", { tone: "error" });
    }
  };
  const shareBox = p.link && !draft && p.status !== "revoked";
  const mSum = p.milestones.reduce((a, m) => a + m.bps, 0);

  return (
    <div className="st-page bl">
      <Link href="/studio/billing?tab=proposals" className="bl-back"><ArrowLeft size={15} aria-hidden="true" /> Proposals</Link>
      <PageHead title={p.title || "Proposal"} sub={<>For <Link href={`/studio/leads/${p.lead_id}`}>{p.lead_name}</Link> · <Status value={p.status} /> {p.valid_until && ` · valid until ${day(p.valid_until)}`}</>}>
        <a className="lv-button" href={`/api/studio/billing/pdf?proposal=${id}`} target="_blank" rel="noreferrer"><FileDown size={15} aria-hidden="true" /> PDF</a>
      </PageHead>

      {shareBox && (
        <section className="mg-form bl-share" aria-label="Share link">
          <label>
            Client link {p.status === "accepted" ? "" : "(nothing is emailed: send it yourself)"}
            <input readOnly value={p.link} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <div className="mg-actions">
            <button type="button" onClick={() => void copy(p.link)}><Copy size={14} aria-hidden="true" /> Copy link</button>
            <a className="mg-link" href={p.link} target="_blank" rel="noreferrer"><ExternalLink size={14} aria-hidden="true" /> Open client view</a>
          </div>
          {p.status === "accepted" && <p className="bl-note">Accepted by <strong>{p.accepted_name}</strong> on {day(p.accepted_at)} ({p.accepted_via === "owner" ? "recorded by you" : "client link"}). {CONTRACT_NOTICE}</p>}
          {p.status === "declined" && p.decline_reason && <p className="bl-note">Reason given: {p.decline_reason}</p>}
        </section>
      )}

      <form className="mg-form" aria-label="Proposal" onSubmit={(e) => (e.preventDefault(), void save())}>
        <fieldset disabled={!draft || busy} className="bl-fs">
          <label>Title<input value={p.title} maxLength={160} onChange={(e) => set({ title: e.target.value })} /></label>
          <h2 className="sq-title">Items</h2>
          <LinesEditor lines={p.lines} currency={p.currency} packages={data.packages} monthly disabled={!draft} onChange={(l) => set({ lines: l })} />
          <div className="mg-row">
            <Pick
              label="Discount"
              value={p.discount.kind}
              options={[{ value: "none", label: "No discount" }, { value: "percent", label: "Percent" }, { value: "fixed", label: "Fixed amount" }]}
              onChange={(k) => set({ discount: { kind: k, value: 0 } })}
            />
            {p.discount.kind === "percent" && <PercentField label="Discount %" bps={p.discount.value} onChange={(v) => set({ discount: { kind: "percent", value: v } })} />}
            {p.discount.kind === "fixed" && <MoneyField label="Discount amount" minor={p.discount.value} currency={p.currency} onChange={(v) => set({ discount: { kind: "fixed", value: v } })} />}
          </div>
          <div className="mg-row">
            <label>Tax name<input value={p.tax_label} maxLength={40} placeholder="VAT" onChange={(e) => set({ tax_label: e.target.value })} /></label>
            <PercentField label="Tax rate %" bps={p.tax_bps} onChange={(b) => set({ tax_bps: b })} />
          </div>
          <label className="mg-check"><input type="checkbox" checked={p.tax_inclusive} onChange={(e) => set({ tax_inclusive: e.target.checked })} /><span>Prices include tax</span></label>
        </fieldset>

        <div className="bl-totals" role="group" aria-label="Totals">
          <div><span>Subtotal</span><span>{formatMoney(calc.subtotal, p.currency)}</span></div>
          {calc.discount > 0 && <div><span>Discount</span><span>-{formatMoney(calc.discount, p.currency)}</span></div>}
          {(p.tax_bps > 0 || calc.tax > 0) && <div><span>{p.tax_inclusive ? "Includes " : ""}{p.tax_label || "Tax"} {percentText(p.tax_bps)}</span><span>{formatMoney(calc.tax, p.currency)}</span></div>}
          <div className="b"><span>Project total</span><span data-testid="proposal-total">{formatMoney(calc.total, p.currency)}</span></div>
          {calc.monthly > 0 && <div><span>Monthly services{p.tax_bps > 0 ? ` (incl. ${p.tax_label || "tax"})` : ""}</span><span>{formatMoney(calc.monthly, p.currency)} / month</span></div>}
          {calc.error && <p className="bl-err" role="alert">{calc.error}</p>}
        </div>

        <fieldset disabled={!draft || busy} className="bl-fs">
          <h2 className="sq-title">Payment schedule</h2>
          <ul className="bl-ms">
            {p.milestones.map((m, i) => (
              <li key={i}>
                <label><span className="sr-only">Payment {i + 1} name</span><input value={m.label} maxLength={60} onChange={(e) => set({ milestones: p.milestones.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) })} /></label>
                <PercentField label={`Payment ${i + 1} share %`} bps={m.bps} onChange={(b) => set({ milestones: p.milestones.map((x, k) => (k === i ? { ...x, bps: b } : x)) })} />
                {draft && p.milestones.length > 1 && <button type="button" className="bl-icon" aria-label={`Remove payment ${i + 1}`} onClick={() => set({ milestones: p.milestones.filter((_, k) => k !== i) })}>×</button>}
              </li>
            ))}
          </ul>
          <p className="bl-note" data-ok={mSum === 10000} role="status">Shares add up to {percentText(mSum)}{mSum === 10000 ? "" : ": they must total 100%"}.</p>
          {draft && p.milestones.length < 6 && <button type="button" onClick={() => set({ milestones: [...p.milestones, { label: "Milestone", bps: 1 }] })}>Add a payment</button>}
          <h2 className="sq-title">Wording</h2>
          <label>Scope<textarea rows={5} maxLength={1600} value={p.scope} onChange={(e) => set({ scope: e.target.value })} /></label>
          <div className="mg-row">
            <label>Timeline<input maxLength={100} value={p.timeline} onChange={(e) => set({ timeline: e.target.value })} /></label>
            <label>Valid for (days after sending)<input type="number" min={1} max={180} value={p.valid_days} onChange={(e) => set({ valid_days: Number(e.target.value) })} /></label>
          </div>
          <label>Terms<textarea rows={4} maxLength={4000} value={p.terms} onChange={(e) => set({ terms: e.target.value })} /></label>
          <label>Agreement text (shown above the Accept button)<textarea rows={4} maxLength={6000} value={p.contract_text} onChange={(e) => set({ contract_text: e.target.value })} /></label>
          <p className="bl-note">{CONTRACT_NOTICE} This notice is always shown to the client.</p>
        </fieldset>

        <div className="mg-actions">
          {draft ? (
            <>
              <button type="submit" disabled={busy}>Save draft</button>
              <button
                type="button"
                className="primary"
                disabled={busy || !!calc.error || mSum !== 10000}
                onClick={async () => {
                  if (!(await ask.confirm({ title: "Make this proposal available?", body: "This saves it and creates the client link. Nothing is emailed: you copy the link and send it yourself. After this the proposal cannot be edited (duplicate it to change it).", confirm: "Create link" }))) return;
                  const saved = await save();
                  if (saved) await act({ op: "proposal-send", id });
                }}
              >
                Save and create link
              </button>
              <button type="button" className="mg-danger" disabled={busy} onClick={async () => { if (await ask.confirm({ title: "Delete this draft?", tone: "danger", confirm: "Delete" })) await act({ op: "proposal-delete", id }, () => router.push("/studio/billing?tab=proposals")); }}>Delete draft</button>
            </>
          ) : (
            <>
              <button type="button" disabled={busy} onClick={() => void act({ op: "proposal-duplicate", id }, (r) => void (r.id && router.push(`/studio/billing/proposals/${r.id}`)))}>Duplicate as new draft</button>
              {(p.status === "sent" || p.status === "viewed") && (
                <>
                  <button type="button" disabled={busy} onClick={async () => { const name = await ask.prompt({ title: "Record acceptance", body: "Use this when the client agreed outside the link (a call, a message). It records the name, the time and that you entered it.", confirm: "Record as accepted", input: { label: "Client's full name", max: 100 } }); if (name) await act({ op: "proposal-accept", id, name, agreed: true }); }}>Record acceptance</button>
                  <button type="button" disabled={busy} onClick={async () => { const reason = await ask.prompt({ title: "Mark as declined", confirm: "Mark declined", input: { label: "Reason (optional)", max: 500 } }); if (reason !== null) await act({ op: "proposal-decline", id, reason }); }}>Mark declined</button>
                  <button type="button" className="mg-danger" disabled={busy} onClick={async () => { if (await ask.confirm({ title: "Withdraw this proposal?", body: "The client link stops working. You can duplicate it to send a corrected version.", tone: "danger", confirm: "Withdraw" })) await act({ op: "proposal-revoke", id }); }}>Withdraw</button>
                </>
              )}
            </>
          )}
        </div>
      </form>

      {p.status === "accepted" && (
        <section className="mg-form" aria-labelledby="bl-inv">
          <h2 id="bl-inv" className="sq-title">Invoices</h2>
          {data.invoices.length === 0 ? (
            <button type="button" className="primary" disabled={busy} onClick={() => void act({ op: "invoices-from-proposal", id })}>Create draft invoices</button>
          ) : (
            <ul className="bl-list">
              {data.invoices.map((i) => (
                <li key={i.id}>
                  <span><Link href={`/studio/billing/invoices/${i.id}`}>{i.number ?? "Draft"} · {i.label}</Link> · {formatMoney(i.total_minor, i.currency)} <Status value={i.status} overdue={i.overdue} /></span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <section className="mg-form" aria-labelledby="bl-hist">
        <h2 id="bl-hist" className="sq-title">History</h2>
        <ul className="bl-hist">
          {data.events.map((e, k) => <li key={k}><time dateTime={e.ts}>{e.ts.slice(0, 16).replace("T", " ")}</time> {e.action}{e.detail && ` · ${e.detail}`}</li>)}
        </ul>
      </section>
    </div>
  );
}
