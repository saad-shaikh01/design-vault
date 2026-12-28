"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Copy, ExternalLink, FileDown } from "lucide-react";
import type { Invoice } from "../../../lib/studio/billing/invoices";
import { formatMoney, totals, type Discount } from "../../../lib/studio/billing/money";
import { post } from "../client";
import { useToast } from "../toast";
import { useAsk } from "../dialog";
import { PageHead } from "../ui";
import { api, changed, day, load, MoneyField, PercentField, Pick, Status } from "./common";
import { LinesEditor } from "./lines";

type I = Omit<Invoice, "token"> & { lead_name: string; link: string };
type Data = {
  invoice: I;
  payments: { id: string; amount_minor: number; method: string; reference: string; paid_on: string; note: string }[];
  credits: { id: string; number: string; amount_minor: number; reason: string; created_at: string }[];
  events: { ts: string; action: string; detail: string }[];
  provider: string;
};
const methods = [
  { value: "bank", label: "Bank transfer" }, { value: "wallet", label: "Mobile wallet" }, { value: "card_link", label: "Payment link (paid online)" },
  { value: "cash", label: "Cash" }, { value: "other", label: "Other" },
] as const;

export function InvoiceView({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const ask = useAsk();
  const [data, setData] = useState<Data>();
  const [i, setI] = useState<I>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pay, setPay] = useState<{ amount: number; method: (typeof methods)[number]["value"]; on: string; ref: string }>();
  const [credit, setCredit] = useState<{ amount: number; reason: string }>();
  const reload = useCallback(
    () =>
      load<Data>(`invoice=${id}`)
        .then((d) => (setData(d), setI(d.invoice), setError("")))
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load")),
    [id],
  );
  useEffect(() => void reload(), [reload]);
  if (error) return <div className="st-page bl"><div className="st-error" role="alert"><strong>Could not load the invoice</strong><span>{error}</span><button type="button" onClick={() => void reload()}>Try again</button></div></div>;
  if (!i || !data) return <div className="st-page bl"><div className="mg-skeleton" aria-hidden="true"><span /><span /></div></div>;
  const draft = i.status === "draft";
  const open = i.status === "issued" || i.status === "partial";
  const set = (patch: Partial<I>) => setI({ ...i, ...patch });
  const act = async (body: Record<string, unknown>, after?: () => void) => {
    setBusy(true);
    try {
      const r = await post<{ message: string; link?: string }>(api, body);
      toast(r.message);
      changed();
      after?.();
      await reload();
      return r;
    } catch (e) {
      toast(e instanceof Error ? e.message : "That did not work", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  const calc = (() => {
    try {
      const d: Discount = i.discount.kind === "percent" ? { kind: "percent", bps: i.discount.value } : i.discount.kind === "fixed" ? { kind: "fixed", minor: i.discount.value } : { kind: "none" };
      return i.fixed_amounts || !draft ? { subtotal: i.subtotal_minor, discount: i.discount_minor, tax: i.tax_minor, total: i.total_minor } : totals(i.lines, d, i.tax_bps, i.tax_inclusive);
    } catch {
      return { subtotal: 0, discount: 0, tax: 0, total: 0 };
    }
  })();
  const body = () => ({
    label: i.label, notes: i.notes, payment_link: i.payment_link, payment_instructions: i.payment_instructions, due_date: i.due_date ?? undefined,
    ...(draft && !i.fixed_amounts ? { lines: i.lines.map((l) => ({ id: l.id, description: l.description, qty: l.qty, unit_minor: l.unit_minor })), discount: i.discount.kind === "none" ? { kind: "none" } : i.discount } : {}),
  });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(i.link);
      toast("Link copied");
    } catch {
      toast("Copy the link from the box", { tone: "error" });
    }
  };
  return (
    <div className="st-page bl">
      <Link href="/studio/billing?tab=invoices" className="bl-back"><ArrowLeft size={15} aria-hidden="true" /> Invoices</Link>
      <PageHead title={`${i.number ?? "Draft invoice"} · ${i.label}`} sub={<>For <Link href={`/studio/leads/${i.lead_id}`}>{i.lead_name}</Link> · <Status value={i.status} overdue={i.overdue} /></>}>
        <a className="lv-button" href={`/api/studio/billing/pdf?invoice=${id}`} target="_blank" rel="noreferrer"><FileDown size={15} aria-hidden="true" /> PDF</a>
      </PageHead>

      {!draft && i.link && (
        <section className="mg-form bl-share" aria-label="Share link">
          <label>Client link (expires {day(i.link_expires)})<input readOnly value={i.link} onFocus={(e) => e.currentTarget.select()} /></label>
          <div className="mg-actions">
            <button type="button" onClick={() => void copy()}><Copy size={14} aria-hidden="true" /> Copy link</button>
            <a className="mg-link" href={i.link} target="_blank" rel="noreferrer"><ExternalLink size={14} aria-hidden="true" /> Open client view</a>
          </div>
        </section>
      )}

      <form className="mg-form" aria-label="Invoice" onSubmit={(e) => (e.preventDefault(), void act({ op: "invoice-save", id, invoice: body() }))}>
        {!draft && <p className="bl-note">Issued invoices are locked. Amounts, dates and numbers cannot change; use a credit note or void it if something is wrong.</p>}
        <fieldset disabled={!draft || busy} className="bl-fs">
          <label>Label<input value={i.label} maxLength={120} onChange={(e) => set({ label: e.target.value })} /></label>
          <h2 className="sq-title">Items</h2>
          <LinesEditor lines={i.lines} currency={i.currency} disabled={!draft || i.fixed_amounts} onChange={(l) => set({ lines: l })} />
          {draft && !i.fixed_amounts && (
            <div className="mg-row">
              <Pick label="Discount" value={i.discount.kind} options={[{ value: "none", label: "No discount" }, { value: "percent", label: "Percent" }, { value: "fixed", label: "Fixed amount" }]} onChange={(k) => set({ discount: { kind: k, value: 0 } })} />
              {i.discount.kind === "percent" && <PercentField label="Discount %" bps={i.discount.value} onChange={(v) => set({ discount: { kind: "percent", value: v } })} />}
              {i.discount.kind === "fixed" && <MoneyField label="Discount amount" minor={i.discount.value} currency={i.currency} onChange={(v) => set({ discount: { kind: "fixed", value: v } })} />}
            </div>
          )}
        </fieldset>
        <div className="bl-totals" role="group" aria-label="Totals">
          <div><span>Subtotal</span><span>{formatMoney(calc.subtotal, i.currency)}</span></div>
          {calc.discount > 0 && <div><span>Discount</span><span>-{formatMoney(calc.discount, i.currency)}</span></div>}
          {(calc.tax > 0 || i.tax_bps > 0) && <div><span>{i.tax_label || "Tax"}</span><span>{formatMoney(calc.tax, i.currency)}</span></div>}
          <div className="b"><span>Total</span><span data-testid="invoice-total">{formatMoney(calc.total, i.currency)}</span></div>
          {!draft && i.paid_minor > 0 && <div><span>Paid</span><span>-{formatMoney(i.paid_minor, i.currency)}</span></div>}
          {!draft && i.credited_minor > 0 && <div><span>Credited</span><span>-{formatMoney(i.credited_minor, i.currency)}</span></div>}
          {!draft && <div className="b"><span>Balance due</span><span data-testid="invoice-balance">{formatMoney(i.balance_minor, i.currency)}</span></div>}
        </div>
        <fieldset disabled={busy || i.status === "void" || i.status === "paid" || i.status === "credited"} className="bl-fs">
          {draft && <label>Due date<input type="date" value={i.due_date ?? ""} onChange={(e) => set({ due_date: e.target.value || null })} /><small className="bl-note">Leave empty to use your default (days after issue).</small></label>}
          <label>How to pay (shown on the invoice)<textarea rows={3} maxLength={1500} value={i.payment_instructions} placeholder="Defaults from Billing settings when you issue" onChange={(e) => set({ payment_instructions: e.target.value })} /></label>
          <label>Payment link (optional)<input maxLength={500} value={i.payment_link} placeholder="https://" onChange={(e) => set({ payment_link: e.target.value })} /></label>
          <label>Notes<textarea rows={2} maxLength={1500} value={i.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
        </fieldset>
        <div className="mg-actions">
          {(draft || open) && <button type="submit" disabled={busy}>{draft ? "Save draft" : "Save payment details"}</button>}
          {open && <button type="button" disabled={busy} onClick={() => void act({ op: "invoice-link", id })}>Add the default payment link</button>}
          {draft && (
            <>
              <button
                type="button"
                className="primary"
                disabled={busy || calc.total <= 0}
                onClick={async () => {
                  if (!(await ask.confirm({ title: "Issue this invoice?", body: "It gets the next invoice number and its amounts are locked. You can still add payments, credit notes or void it.", confirm: "Issue invoice" }))) return;
                  const saved = await act({ op: "invoice-save", id, invoice: body() });
                  if (saved) await act({ op: "invoice-issue", id });
                }}
              >
                Save and issue
              </button>
              <button type="button" className="mg-danger" disabled={busy} onClick={async () => { if (await ask.confirm({ title: "Delete this draft?", tone: "danger", confirm: "Delete" })) await act({ op: "invoice-delete", id }, () => router.push("/studio/billing?tab=invoices")); }}>Delete draft</button>
            </>
          )}
        </div>
      </form>

      {open && (
        <section className="mg-form" aria-labelledby="bl-pay">
          <h2 id="bl-pay" className="sq-title">Record a payment</h2>
          <p className="bl-note">Studio does not collect money. Record what you received here, by hand.</p>
          <div className="mg-actions">
            <button type="button" className="primary" disabled={busy} onClick={async () => { if (await ask.confirm({ title: `Mark ${i.number} as paid?`, body: `Records a payment of ${formatMoney(i.balance_minor, i.currency)} received today.`, confirm: "Mark paid" })) await act({ op: "invoice-mark-paid", id }); }}>Mark paid in full</button>
            <button type="button" aria-expanded={!!pay} onClick={() => setPay(pay ? undefined : { amount: i.balance_minor, method: "bank", on: new Date().toISOString().slice(0, 10), ref: "" })}>Part payment…</button>
            <button type="button" aria-expanded={!!credit} onClick={() => setCredit(credit ? undefined : { amount: 0, reason: "" })}>Credit note…</button>
            {i.paid_minor === 0 && i.credited_minor === 0 && (
              <button type="button" className="mg-danger" disabled={busy} onClick={async () => { const reason = await ask.prompt({ title: `Void ${i.number}?`, body: "The number stays used and the invoice can no longer be paid.", tone: "danger", confirm: "Void invoice", input: { label: "Reason", max: 300 } }); if (reason) await act({ op: "invoice-void", id, reason }); }}>Void</button>
            )}
          </div>
          {pay && (
            <form className="bl-sub-form" aria-label="Part payment" onSubmit={(e) => (e.preventDefault(), void act({ op: "invoice-payment", id, payment: { amount_minor: pay.amount, method: pay.method, paid_on: pay.on, reference: pay.ref } }, () => setPay(undefined)))}>
              <MoneyField label="Amount received" minor={pay.amount} currency={i.currency} onChange={(a) => setPay({ ...pay, amount: a })} />
              <Pick label="Method" value={pay.method} options={methods.map((m) => ({ ...m }))} onChange={(m) => setPay({ ...pay, method: m })} />
              <label>Date received<input type="date" required value={pay.on} onChange={(e) => setPay({ ...pay, on: e.target.value })} /></label>
              <label>Reference<input maxLength={120} value={pay.ref} onChange={(e) => setPay({ ...pay, ref: e.target.value })} /></label>
              <button type="submit" className="primary" disabled={busy || pay.amount <= 0}>Record payment</button>
            </form>
          )}
          {credit && (
            <form className="bl-sub-form" aria-label="Credit note" onSubmit={(e) => (e.preventDefault(), void act({ op: "invoice-credit", id, amountMinor: credit.amount, reason: credit.reason }, () => setCredit(undefined)))}>
              <MoneyField label="Credit amount" minor={credit.amount} currency={i.currency} onChange={(a) => setCredit({ ...credit, amount: a })} />
              <label>Reason<input required maxLength={300} value={credit.reason} onChange={(e) => setCredit({ ...credit, reason: e.target.value })} /></label>
              <button type="submit" className="primary" disabled={busy || credit.amount <= 0 || !credit.reason.trim()}>Add credit note</button>
            </form>
          )}
        </section>
      )}
      {(data.payments.length > 0 || data.credits.length > 0) && (
        <section className="mg-form" aria-labelledby="bl-led">
          <h2 id="bl-led" className="sq-title">Payments and credits</h2>
          <ul className="bl-list">
            {data.payments.map((p) => <li key={p.id}><span>{p.paid_on} · {formatMoney(p.amount_minor, i.currency)} · {p.method}{p.reference && ` · ${p.reference}`}</span></li>)}
            {data.credits.map((c) => <li key={c.id}><span>{c.number} · credit {formatMoney(c.amount_minor, i.currency)} · {c.reason}</span></li>)}
          </ul>
        </section>
      )}
      <section className="mg-form" aria-labelledby="bl-hist">
        <h2 id="bl-hist" className="sq-title">History</h2>
        <ul className="bl-hist">{data.events.map((e, k) => <li key={k}><time dateTime={e.ts}>{e.ts.slice(0, 16).replace("T", " ")}</time> {e.action}{e.detail && ` · ${e.detail}`}</li>)}</ul>
      </section>
    </div>
  );
}
