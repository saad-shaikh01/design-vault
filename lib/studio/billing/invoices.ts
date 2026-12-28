import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { db, get, transaction } from "../store";
import { MAX_MINOR, allocate, isCurrency, totals, type Discount } from "./money";
import { getBillingSettings } from "./settings";
import { billingEvent } from "./events";
import { getProposal } from "./proposals";
import { lineInput, type Party, type ProposalLine } from "./lines";

export type InvoiceStatus = "draft" | "issued" | "partial" | "paid" | "credited" | "void";
export const invoiceTransitions: Record<InvoiceStatus, InvoiceStatus[]> = {
  draft: ["issued"],
  issued: ["partial", "paid", "credited", "void"],
  partial: ["paid", "credited"],
  paid: [],
  credited: [],
  void: [],
};
export const canInvoiceTransition = (a: InvoiceStatus, b: InvoiceStatus) => invoiceTransitions[a].includes(b);

export type Invoice = {
  id: string;
  number: string | null;
  seq: number | null;
  lead_id: string;
  proposal_id: string | null;
  kind: "milestone" | "standalone" | "maintenance";
  label: string;
  status: InvoiceStatus;
  token: string;
  currency: string;
  lines: ProposalLine[];
  discount: { kind: "none" | "percent" | "fixed"; value: number };
  tax_bps: number;
  tax_label: string;
  tax_inclusive: boolean;
  subtotal_minor: number;
  discount_minor: number;
  tax_minor: number;
  total_minor: number;
  fixed_amounts: boolean;
  paid_minor: number;
  credited_minor: number;
  balance_minor: number;
  overdue: boolean;
  seller: Party;
  client: Party;
  notes: string;
  payment_link: string;
  payment_instructions: string;
  issue_date: string | null;
  due_date: string | null;
  link_expires: string | null;
  created_at: string;
  updated_at: string;
  issued_at: string | null;
  paid_at: string | null;
  voided_at: string | null;
  void_reason: string;
};
type Row = Record<string, unknown>;
const parse = <T>(s: unknown, fallback: T): T => {
  try {
    return JSON.parse(String(s)) as T;
  } catch {
    return fallback;
  }
};
export const day = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, n: number) => day(new Date(Date.parse(date + "T00:00:00Z") + n * 86_400_000));
const balanceOf = (r: { total_minor: number; paid_minor: number; credited_minor: number }) =>
  Math.max(0, r.total_minor - r.paid_minor - r.credited_minor);

function out(r: Row, now = new Date()): Invoice {
  const inv = {
    ...(r as unknown as Invoice),
    lines: parse(r.lines, []),
    seller: parse(r.seller, { name: "" }),
    client: parse(r.client, { name: "" }),
    tax_inclusive: !!r.tax_inclusive,
    fixed_amounts: !!r.fixed_amounts,
    discount: { kind: r.discount_kind as "none", value: Number(r.discount_value) },
  } as Invoice;
  inv.balance_minor = inv.status === "void" || inv.status === "draft" ? (inv.status === "draft" ? inv.total_minor : 0) : balanceOf(inv);
  inv.overdue = (inv.status === "issued" || inv.status === "partial") && !!inv.due_date && inv.due_date < day(now);
  return inv;
}
export function getInvoice(id: string, now = new Date()): Invoice {
  const r = db().prepare("SELECT * FROM invoices WHERE id=?").get(id) as Row | undefined;
  if (!r) throw Error("Invoice not found");
  return out(r, now);
}
export function invoiceByToken(token: string, now = new Date()): Invoice | undefined {
  if (!/^[a-f0-9]{48}$/.test(token)) return undefined;
  const r = db().prepare("SELECT * FROM invoices WHERE token=?").get(token) as Row | undefined;
  if (!r || r.status === "draft") return undefined;
  return out(r, now);
}
export const linkExpired = (i: Invoice, now = new Date()) => !!i.link_expires && i.link_expires < day(now);
export function listInvoices(opts: { leadId?: string; proposalId?: string; status?: string } = {}, now = new Date()) {
  const where: string[] = [];
  const args: string[] = [];
  if (opts.leadId) {
    where.push("lead_id=?");
    args.push(opts.leadId);
  }
  if (opts.proposalId) {
    where.push("proposal_id=?");
    args.push(opts.proposalId);
  }
  if (opts.status) {
    where.push("status=?");
    args.push(opts.status);
  }
  return (
    db()
      .prepare(`SELECT * FROM invoices ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY COALESCE(seq,1e12) DESC,created_at DESC LIMIT 500`)
      .all(...args) as Row[]
  ).map((r) => out(r, now));
}
export function listCredits(invoiceId: string) {
  return db()
    .prepare("SELECT id,number,amount_minor,reason,created_at FROM credit_notes WHERE invoice_id=? ORDER BY seq")
    .all(invoiceId) as { id: string; number: string; amount_minor: number; reason: string; created_at: string }[];
}
export function listPayments(invoiceId: string) {
  return db()
    .prepare("SELECT id,amount_minor,method,reference,paid_on,note,created_at FROM payments WHERE invoice_id=? ORDER BY created_at,rowid")
    .all(invoiceId) as { id: string; amount_minor: number; method: string; reference: string; paid_on: string; note: string; created_at: string }[];
}

/** Next number of a series. Runs inside the caller's transaction; the counter only moves forward, so a number is never reused. */
export function nextNumber(series: "invoice" | "credit", prefix: string) {
  db().prepare("INSERT OR IGNORE INTO billing_counters(name,next) VALUES(?,1)").run(series);
  const { next } = db().prepare("SELECT next FROM billing_counters WHERE name=?").get(series) as { next: number };
  db().prepare("UPDATE billing_counters SET next=? WHERE name=?").run(next + 1, series);
  return { seq: next, number: `${prefix}-${String(next).padStart(4, "0")}` };
}

const newToken = () => randomBytes(24).toString("hex");
const partyOf = (leadId: string): Party => {
  const l = get(leadId);
  return { name: l.profile.name, contact: l.profile.contact || "", email: l.profile.email || "" };
};
function insertDraft(i: {
  leadId: string;
  proposalId?: string;
  kind: Invoice["kind"];
  label: string;
  currency: string;
  lines: ProposalLine[];
  discount?: Invoice["discount"];
  taxBps: number;
  taxLabel: string;
  taxInclusive: boolean;
  t: { subtotal: number; discount: number; tax: number; total: number };
  fixed: boolean;
  notes?: string;
  now: Date;
}) {
  const id = randomUUID();
  const iso = i.now.toISOString();
  db()
    .prepare(
      `INSERT INTO invoices(id,lead_id,proposal_id,kind,label,status,token,currency,lines,discount_kind,discount_value,tax_bps,tax_label,
 tax_inclusive,subtotal_minor,discount_minor,tax_minor,total_minor,fixed_amounts,client,notes,created_at,updated_at)
 VALUES(?,?,?,?,?,'draft',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      id, i.leadId, i.proposalId ?? null, i.kind, i.label, newToken(), i.currency, JSON.stringify(i.lines), i.discount?.kind ?? "none",
      i.discount?.value ?? 0, i.taxBps, i.taxLabel, +i.taxInclusive, i.t.subtotal, i.t.discount, i.t.tax, i.t.total, +i.fixed,
      JSON.stringify(partyOf(i.leadId)), i.notes ?? "", iso, iso,
    );
  billingEvent("invoice", id, "draft created", i.label, i.now);
  return id;
}

/**
 * Draft invoices for an accepted proposal: one per payment milestone. Net and tax are split with the
 * largest-remainder method, so the invoices add up to the proposal total to the last minor unit.
 * Idempotent: a proposal gets its milestone invoices once.
 */
export function createInvoicesFromProposal(proposalId: string, now = new Date()): Invoice[] {
  return transaction(() => {
    const p = getProposal(proposalId, now);
    if (p.status !== "accepted") throw Error("Invoices are created for accepted proposals");
    const existing = listInvoices({ proposalId }, now).filter((i) => i.kind === "milestone");
    if (existing.length) return existing;
    const oneOff = p.lines.filter((l) => !l.interval);
    if (!oneOff.length || p.total_minor <= 0) return [];
    const net = p.total_minor - p.tax_minor;
    const weights = p.milestones.map((m) => m.bps);
    const nets = allocate(net, weights);
    const taxes = allocate(p.tax_minor, weights);
    const ids = p.milestones.map((m, k) => {
      const pct = m.bps % 100 ? (m.bps / 100).toFixed(2) : String(m.bps / 100);
      const label = p.milestones.length === 1 ? m.label : `${m.label} (${pct}%)`;
      return insertDraft({
        leadId: p.lead_id,
        proposalId: p.id,
        kind: "milestone",
        label,
        currency: p.currency,
        lines: [{ id: randomUUID(), kind: "custom", description: `${label}: ${p.title}`.slice(0, 200), qty: 1, unit_minor: nets[k], interval: "" }],
        taxBps: p.tax_bps,
        taxLabel: p.tax_label,
        taxInclusive: false,
        t: { subtotal: nets[k], discount: 0, tax: taxes[k], total: nets[k] + taxes[k] },
        fixed: true,
        now,
      });
    });
    return ids.map((id) => getInvoice(id, now));
  });
}

export const invoiceInput = z.object({
  label: z.string().trim().max(120).default(""),
  currency: z.string().trim().toUpperCase().refine(isCurrency, "Unsupported currency").optional(),
  lines: z.array(lineInput.omit({ interval: true, kind: true, package_id: true }).extend({ id: z.string().optional() })).min(1).max(40).optional(),
  discount: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("none") }),
      z.object({ kind: z.literal("percent"), value: z.number().int().min(0).max(10_000) }),
      z.object({ kind: z.literal("fixed"), value: z.number().int().min(0).max(MAX_MINOR) }),
    ])
    .optional(),
  notes: z.string().trim().max(1500).optional(),
  payment_link: z
    .string()
    .trim()
    .max(500)
    .refine((v) => !v || /^https?:\/\/[^\s<>"']+$/i.test(v), "Use a full https:// link")
    .optional(),
  payment_instructions: z.string().trim().max(1500).optional(),
  due_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

/** A standalone draft invoice (extra work, one-off fees). Tax defaults come from the owner's settings. */
export function createInvoice(input: { leadId: string; label?: string; lines: unknown; discount?: unknown; currency?: string }, now = new Date()) {
  get(input.leadId);
  const s = getBillingSettings();
  const parsed = invoiceInput.parse({ label: input.label ?? "", lines: input.lines, discount: input.discount, currency: input.currency });
  if (!parsed.lines) throw Error("Add at least one line");
  const lines: ProposalLine[] = parsed.lines.map((l) => ({ ...l, id: l.id ?? randomUUID(), kind: "custom", interval: "" }));
  const d = parsed.discount ?? { kind: "none" as const };
  const t = totals(lines, toDiscount(d), s.taxBps, s.taxInclusive);
  const id = insertDraft({
    leadId: input.leadId,
    kind: "standalone",
    label: parsed.label || "Invoice",
    currency: parsed.currency ?? s.currency,
    lines,
    discount: d.kind === "none" ? { kind: "none", value: 0 } : d,
    taxBps: s.taxBps,
    taxLabel: s.taxLabel,
    taxInclusive: s.taxInclusive,
    t,
    fixed: false,
    now,
  });
  return getInvoice(id, now);
}
const toDiscount = (d: { kind: string; value?: number }): Discount =>
  d.kind === "percent" ? { kind: "percent", bps: d.value ?? 0 } : d.kind === "fixed" ? { kind: "fixed", minor: d.value ?? 0 } : { kind: "none" };

export function saveInvoice(id: string, input: unknown, now = new Date()): Invoice {
  const cur = getInvoice(id, now);
  const p = invoiceInput.parse(input);
  const iso = now.toISOString();
  if (cur.status !== "draft") {
    // issued invoices keep every amount; only the way to pay and notes can still change
    db()
      .prepare("UPDATE invoices SET notes=COALESCE(?,notes),payment_link=COALESCE(?,payment_link),payment_instructions=COALESCE(?,payment_instructions),updated_at=? WHERE id=?")
      .run(p.notes ?? null, p.payment_link ?? null, p.payment_instructions ?? null, iso, id);
    billingEvent("invoice", id, "payment details updated", "", now);
    return getInvoice(id, now);
  }
  if (p.lines && !cur.fixed_amounts) {
    const lines: ProposalLine[] = p.lines.map((l) => ({ ...l, id: l.id ?? randomUUID(), kind: "custom", interval: "" }));
    const d = p.discount ?? { kind: "none" as const };
    const t = totals(lines, toDiscount(d), cur.tax_bps, cur.tax_inclusive);
    db()
      .prepare("UPDATE invoices SET lines=?,discount_kind=?,discount_value=?,subtotal_minor=?,discount_minor=?,tax_minor=?,total_minor=? WHERE id=?")
      .run(JSON.stringify(lines), d.kind, d.kind === "none" ? 0 : d.value, t.subtotal, t.discount, t.tax, t.total, id);
  }
  db()
    .prepare(
      "UPDATE invoices SET label=COALESCE(?,label),notes=COALESCE(?,notes),payment_link=COALESCE(?,payment_link),payment_instructions=COALESCE(?,payment_instructions),due_date=COALESCE(?,due_date),updated_at=? WHERE id=?",
    )
    .run(p.label || null, p.notes ?? null, p.payment_link ?? null, p.payment_instructions ?? null, p.due_date ?? null, iso, id);
  return getInvoice(id, now);
}
export function deleteInvoice(id: string, now = new Date()) {
  const i = getInvoice(id, now);
  if (i.status !== "draft") throw Error("Issued invoices cannot be deleted. Void it or add a credit note.");
  db().prepare("DELETE FROM invoices WHERE id=?").run(id);
}

/** Draft → issued. Allocates the next invoice number and freezes every amount (also enforced by a trigger). */
export function issueInvoice(id: string, opts: { dueDate?: string } = {}, now = new Date()): Invoice {
  return transaction(() => {
    const i = getInvoice(id, now);
    if (!canInvoiceTransition(i.status, "issued")) throw Error("Only a draft can be issued");
    if (i.total_minor <= 0) throw Error("The invoice total must be above zero");
    const s = getBillingSettings();
    if (!s.businessName) throw Error("Set your business name in Billing settings before issuing invoices");
    const { seq, number } = nextNumber("invoice", s.invoicePrefix);
    const issue = day(now);
    const due = opts.dueDate ?? i.due_date ?? addDays(issue, s.invoiceDueDays);
    if (due < issue) throw Error("The due date is before the issue date");
    const seller: Party = { name: s.businessName, address: s.businessAddress, email: s.businessEmail, taxId: s.taxId };
    db()
      .prepare(
        `UPDATE invoices SET status='issued',number=?,seq=?,issue_date=?,due_date=?,link_expires=?,issued_at=?,seller=?,client=?,
 payment_link=CASE WHEN payment_link='' THEN ? ELSE payment_link END,
 payment_instructions=CASE WHEN payment_instructions='' THEN ? ELSE payment_instructions END,updated_at=? WHERE id=?`,
      )
      .run(
        number, seq, issue, due, addDays(issue, s.invoiceLinkDays), now.toISOString(), JSON.stringify(seller), JSON.stringify(partyOf(i.lead_id)),
        s.paymentLink, s.paymentInstructions, now.toISOString(), id,
      );
    billingEvent("invoice", id, "issued", number, now);
    return getInvoice(id, now);
  });
}

const money = z.number().int().min(1).max(MAX_MINOR);
export const paymentInput = z.object({
  amount_minor: money,
  method: z.enum(["bank", "wallet", "card_link", "cash", "other"]).default("other"),
  reference: z.string().trim().max(120).default(""),
  paid_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().trim().max(300).default(""),
});
function settle(id: string, now: Date) {
  const r = db().prepare("SELECT total_minor,paid_minor,credited_minor,status,paid_at FROM invoices WHERE id=?").get(id) as {
    total_minor: number;
    paid_minor: number;
    credited_minor: number;
    status: InvoiceStatus;
    paid_at: string | null;
  };
  const bal = balanceOf(r);
  const next: InvoiceStatus = bal === 0 ? (r.paid_minor > 0 ? "paid" : "credited") : r.paid_minor > 0 ? "partial" : "issued";
  const paidAt = next === "paid" ? (r.paid_at ?? now.toISOString()) : null;
  db().prepare("UPDATE invoices SET status=?,paid_at=?,updated_at=? WHERE id=?").run(next, paidAt, now.toISOString(), id);
  return next;
}
/** Manual payment record (bank transfer, wallet, a payment link paid elsewhere). Studio never moves money. */
export function recordPayment(id: string, input: unknown, now = new Date()): Invoice {
  return transaction(() => {
    const i = getInvoice(id, now);
    if (i.status !== "issued" && i.status !== "partial") throw Error(`A ${i.status} invoice cannot take a payment`);
    const p = paymentInput.parse(input);
    if (p.amount_minor > i.balance_minor) throw Error("The payment is more than the balance due");
    const pid = randomUUID();
    db()
      .prepare("INSERT INTO payments(id,invoice_id,amount_minor,method,reference,paid_on,note,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(pid, id, p.amount_minor, p.method, p.reference, p.paid_on, p.note, now.toISOString());
    db().prepare("UPDATE invoices SET paid_minor=paid_minor+? WHERE id=?").run(p.amount_minor, id);
    const status = settle(id, now);
    billingEvent("payment", pid, "recorded", `${i.number} ${p.amount_minor}`, now);
    billingEvent("invoice", id, status === "paid" ? "paid" : "part paid", `${p.amount_minor} via ${p.method}`, now);
    return getInvoice(id, now);
  });
}
/** The "mark paid" button: records the whole remaining balance. */
export function markPaid(id: string, input: { method?: string; reference?: string; paid_on?: string; note?: string } = {}, now = new Date()) {
  const i = getInvoice(id, now);
  return recordPayment(id, { ...input, amount_minor: i.balance_minor, paid_on: input.paid_on ?? day(now) }, now);
}
/** Void an issued invoice nobody has paid. Its number stays used. Paid or part-paid invoices need a credit note. */
export function voidInvoice(id: string, reason: string, now = new Date()): Invoice {
  return transaction(() => {
    const i = getInvoice(id, now);
    if (!canInvoiceTransition(i.status, "void")) throw Error(`A ${i.status} invoice cannot be voided`);
    if (i.paid_minor > 0 || i.credited_minor > 0) throw Error("This invoice has payments or credits. Issue a credit note instead.");
    const r = z.string().trim().min(1, "Give a reason").max(300).parse(reason);
    db().prepare("UPDATE invoices SET status='void',voided_at=?,void_reason=?,updated_at=? WHERE id=?").run(now.toISOString(), r, now.toISOString(), id);
    billingEvent("invoice", id, "voided", r, now);
    return getInvoice(id, now);
  });
}
/** Credit note against an issued invoice. Reduces what is owed; the invoice itself is never edited. */
export function creditInvoice(id: string, amountMinor: number, reason: string, now = new Date()): Invoice {
  return transaction(() => {
    const i = getInvoice(id, now);
    if (i.status === "draft" || i.status === "void") throw Error(`A ${i.status} invoice cannot be credited`);
    const amount = money.parse(amountMinor);
    if (amount > i.total_minor - i.credited_minor) throw Error("The credit is more than the invoice total");
    if (i.status !== "paid" && amount > i.balance_minor) throw Error("The credit is more than the balance due");
    const r = z.string().trim().min(1, "Give a reason").max(300).parse(reason);
    const s = getBillingSettings();
    const { seq, number } = nextNumber("credit", s.creditPrefix);
    db()
      .prepare("INSERT INTO credit_notes(id,number,seq,invoice_id,amount_minor,reason,created_at) VALUES(?,?,?,?,?,?,?)")
      .run(randomUUID(), number, seq, id, amount, r, now.toISOString());
    db().prepare("UPDATE invoices SET credited_minor=credited_minor+? WHERE id=?").run(amount, id);
    if (i.status !== "paid") settle(id, now);
    billingEvent("invoice", id, "credit note", `${number} ${amount}`, now);
    return getInvoice(id, now);
  });
}
