import { db, get } from "../store";
import { getBillingSettings } from "./settings";
import { expireDue } from "./proposals";
import { day } from "./invoices";

export type CurrencyRevenue = {
  currency: string;
  pipelineMinor: number;
  pipelineCount: number;
  wonMinor: number;
  wonCount: number;
  avgDealMinor: number;
  collectedMinor: number;
  outstandingMinor: number;
  overdueMinor: number;
  monthlyRecurringMinor: number;
};
/**
 * Revenue figures per currency (amounts in different currencies are never added together).
 * pipeline = sent or viewed proposals still valid; won = accepted proposals (one-off total);
 * collected = all recorded payments; outstanding = balance of issued invoices.
 */
export function revenue(now = new Date()) {
  expireDue(now);
  const cur = new Map<string, CurrencyRevenue>();
  const of = (c: string) => {
    let r = cur.get(c);
    if (!r) cur.set(c, (r = { currency: c, pipelineMinor: 0, pipelineCount: 0, wonMinor: 0, wonCount: 0, avgDealMinor: 0, collectedMinor: 0, outstandingMinor: 0, overdueMinor: 0, monthlyRecurringMinor: 0 }));
    return r;
  };
  of(getBillingSettings().currency);
  const d = db();
  for (const r of d.prepare("SELECT currency,COUNT(*) n,SUM(total_minor) t FROM proposals WHERE status IN ('sent','viewed') GROUP BY currency").all() as { currency: string; n: number; t: number }[]) {
    of(r.currency).pipelineMinor = r.t;
    of(r.currency).pipelineCount = r.n;
  }
  for (const r of d.prepare("SELECT currency,COUNT(*) n,SUM(total_minor) t FROM proposals WHERE status='accepted' GROUP BY currency").all() as { currency: string; n: number; t: number }[]) {
    const x = of(r.currency);
    x.wonMinor = r.t;
    x.wonCount = r.n;
    x.avgDealMinor = r.n ? Math.floor((r.t * 2 + r.n) / (r.n * 2)) : 0; // integer average, rounded half up
  }
  for (const r of d.prepare("SELECT i.currency c,SUM(p.amount_minor) t FROM payments p JOIN invoices i ON i.id=p.invoice_id GROUP BY i.currency").all() as { c: string; t: number }[])
    of(r.c).collectedMinor = r.t;
  const today = day(now);
  for (const r of d.prepare("SELECT currency,total_minor-paid_minor-credited_minor b,due_date FROM invoices WHERE status IN ('issued','partial')").all() as { currency: string; b: number; due_date: string }[]) {
    of(r.currency).outstandingMinor += r.b;
    if (r.due_date < today) of(r.currency).overdueMinor += r.b;
  }
  for (const r of d.prepare("SELECT currency,SUM(amount_minor) t FROM recurring_plans WHERE active=1 GROUP BY currency").all() as { currency: string; t: number }[])
    of(r.currency).monthlyRecurringMinor = r.t;
  // time to close: lead created -> accepted, and proposal sent -> accepted
  const won = d.prepare("SELECT lead_id,sent_at,accepted_at FROM proposals WHERE status='accepted' AND accepted_at IS NOT NULL").all() as { lead_id: string; sent_at: string | null; accepted_at: string }[];
  const fromLead: number[] = [];
  const fromSent: number[] = [];
  for (const w of won) {
    const acc = Date.parse(w.accepted_at);
    if (w.sent_at) fromSent.push((acc - Date.parse(w.sent_at)) / 86_400_000);
    try {
      const created = Date.parse(get(w.lead_id).created);
      if (!Number.isNaN(created)) fromLead.push(Math.max(0, (acc - created) / 86_400_000));
    } catch {
      /* lead removed */
    }
  }
  const avg = (a: number[]) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null);
  return {
    primary: getBillingSettings().currency,
    currencies: [...cur.values()],
    daysToClose: avg(fromLead),
    daysSentToAccepted: avg(fromSent),
    declined: (d.prepare("SELECT COUNT(*) n FROM proposals WHERE status='declined'").get() as { n: number }).n,
    expired: (d.prepare("SELECT COUNT(*) n FROM proposals WHERE status='expired'").get() as { n: number }).n,
  };
}
