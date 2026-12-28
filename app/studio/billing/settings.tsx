"use client";
import { useEffect, useState } from "react";
import { Info } from "lucide-react";
import type { BillingSettings as S } from "../../../lib/studio/billing/settings";
import { post } from "../client";
import { useToast } from "../toast";
import { api, changed, load, PercentField, Pick } from "./common";

export function BillingSettings() {
  const toast = useToast();
  const [s, setS] = useState<S>();
  const [currencies, setCurrencies] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    load<{ settings: S; currencies: string[] }>("view=settings")
      .then((d) => (setS(d.settings), setCurrencies(d.currencies)))
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, []);
  if (error) return <div className="st-error" role="alert"><strong>Could not load settings</strong><span>{error}</span></div>;
  if (!s) return <div className="mg-skeleton" aria-hidden="true"><span /><span /></div>;
  const set = (patch: Partial<S>) => setS({ ...s, ...patch });
  const text = (k: keyof S, label: string, o: { max?: number; area?: boolean; hint?: string } = {}) => (
    <label>
      {label}
      {o.area ? (
        <textarea rows={4} maxLength={o.max} value={String(s[k])} onChange={(e) => set({ [k]: e.target.value } as Partial<S>)} />
      ) : (
        <input maxLength={o.max} value={String(s[k])} onChange={(e) => set({ [k]: e.target.value } as Partial<S>)} />
      )}
      {o.hint && <small className="bl-note">{o.hint}</small>}
    </label>
  );
  return (
    <form
      className="mg-form bl-settings"
      aria-label="Billing settings"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const r = await post<{ message: string }>(api, { op: "settings", settings: s });
          toast(r.message);
          changed();
        } catch (x) {
          toast(x instanceof Error ? x.message : "Could not save", { tone: "error" });
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="mg-banner" role="note">
        <Info size={16} aria-hidden="true" />
        <span>
          Tax rates, terms and contract wording are <strong>yours to write</strong>: Studio ships no legal or tax text and starts with 0% tax. Payments are recorded by hand; no card
          details are taken or stored and no payment service is contacted.
        </span>
      </div>
      <h2 className="sq-title">Your business (printed on proposals and invoices)</h2>
      {text("businessName", "Business name", { max: 120 })}
      <div className="mg-row">{text("businessEmail", "Billing email", { max: 160 })}{text("taxId", "Tax or company ID (optional)", { max: 60 })}</div>
      {text("businessAddress", "Address", { max: 400, area: true })}
      <h2 className="sq-title">Currency and tax</h2>
      <div className="mg-row">
        <Pick label="Default currency" value={s.currency} options={currencies.map((c) => ({ value: c, label: c }))} onChange={(c) => set({ currency: c })} />
        {text("taxLabel", "Tax name (e.g. VAT, GST, Sales tax)", { max: 40 })}
      </div>
      <div className="mg-row">
        <PercentField label="Tax rate %" bps={s.taxBps} onChange={(b) => set({ taxBps: b })} />
        <label className="mg-check"><input type="checkbox" checked={s.taxInclusive} onChange={(e) => set({ taxInclusive: e.target.checked })} /><span>Prices already include tax</span></label>
      </div>
      <h2 className="sq-title">Numbering and timing</h2>
      <div className="mg-row">
        {text("invoicePrefix", "Invoice number prefix", { max: 12, hint: "Numbers are sequential and never reused, even for voided invoices." })}
        {text("creditPrefix", "Credit note prefix", { max: 12 })}
      </div>
      <div className="mg-row">
        <PercentField label="Deposit % (default for new proposals)" bps={s.depositBps} onChange={(b) => set({ depositBps: b })} />
        <label>Proposal valid for (days)<input type="number" min={1} max={180} value={s.proposalValidDays} onChange={(e) => set({ proposalValidDays: Number(e.target.value) })} /></label>
      </div>
      <div className="mg-row">
        <label>Invoice due after (days)<input type="number" min={0} max={120} value={s.invoiceDueDays} onChange={(e) => set({ invoiceDueDays: Number(e.target.value) })} /></label>
        <label>Invoice link lasts (days)<input type="number" min={1} max={730} value={s.invoiceLinkDays} onChange={(e) => set({ invoiceLinkDays: Number(e.target.value) })} /></label>
      </div>
      <h2 className="sq-title">How clients pay</h2>
      {text("paymentInstructions", "Payment instructions", { max: 1500, area: true, hint: "Bank details, wallet numbers, Payoneer or anything you accept. Shown on issued invoices." })}
      {text("paymentLink", "Default payment link (optional)", { max: 500, hint: "A Stripe, Payoneer or other hosted link you created yourself." })}
      <h2 className="sq-title">Your wording</h2>
      {text("termsText", "Terms shown on proposals", { max: 4000, area: true })}
      {text("contractText", "Agreement text shown above the Accept button", { max: 6000, area: true })}
      <div className="mg-actions"><button type="submit" className="primary" disabled={busy}>Save settings</button></div>
    </form>
  );
}
