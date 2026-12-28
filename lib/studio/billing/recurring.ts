import { randomUUID } from "node:crypto";
import { db, get } from "../store";
import { addMonths } from "./money";
import { billingEvent } from "./events";
import { createInvoice, day, getInvoice, type Invoice } from "./invoices";

export type Recurring = {
  id: string;
  lead_id: string;
  proposal_id: string | null;
  description: string;
  amount_minor: number;
  currency: string;
  next_due: string;
  active: boolean;
  lead_name?: string;
};
const out = (r: Record<string, unknown>) => ({ ...(r as unknown as Recurring), active: !!r.active });

/** A monthly maintenance plan. The first reminder falls one month after `from`. Nothing is billed automatically. */
export function createRecurring(i: { leadId: string; proposalId?: string; description: string; amountMinor: number; currency: string; from?: Date }) {
  const id = randomUUID();
  const now = i.from ?? new Date();
  db()
    .prepare("INSERT INTO recurring_plans(id,lead_id,proposal_id,description,amount_minor,currency,next_due,active,created_at) VALUES(?,?,?,?,?,?,?,1,?)")
    .run(id, i.leadId, i.proposalId ?? null, i.description, i.amountMinor, i.currency, addMonths(day(now), 1), now.toISOString());
  billingEvent("recurring", id, "created", i.description, now);
  return id;
}
export function listRecurring(): Recurring[] {
  return (db().prepare("SELECT * FROM recurring_plans ORDER BY next_due").all() as Record<string, unknown>[]).map((r) => {
    const x = out(r);
    try {
      x.lead_name = get(x.lead_id).profile.name;
    } catch {
      x.lead_name = "";
    }
    return x;
  });
}
/** Plans whose next date is today or earlier: these show up as reminders. */
export const dueRecurring = (now = new Date()) => listRecurring().filter((r) => r.active && r.next_due <= day(now));
export function stopRecurring(id: string) {
  db().prepare("UPDATE recurring_plans SET active=0 WHERE id=?").run(id);
  billingEvent("recurring", id, "stopped");
}
/** Creates the draft invoice for the due period and moves the reminder one month on. The owner still issues it. */
export function invoiceRecurring(id: string, now = new Date()): Invoice {
  const r = db().prepare("SELECT * FROM recurring_plans WHERE id=?").get(id) as Record<string, unknown> | undefined;
  if (!r) throw Error("Plan not found");
  const p = out(r);
  if (!p.active) throw Error("This plan is stopped");
  const inv = createInvoice(
    { leadId: p.lead_id, label: `${p.description} · ${p.next_due.slice(0, 7)}`, currency: p.currency, lines: [{ description: `${p.description} (${p.next_due.slice(0, 7)})`, qty: 1, unit_minor: p.amount_minor }] },
    now,
  );
  db().prepare("UPDATE recurring_plans SET next_due=? WHERE id=?").run(addMonths(p.next_due, 1), id);
  db().prepare("UPDATE invoices SET kind='maintenance' WHERE id=?").run(inv.id);
  billingEvent("recurring", id, "invoice drafted", inv.id, now);
  return getInvoice(inv.id, now);
}
