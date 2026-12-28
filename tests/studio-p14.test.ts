import { test, expect, beforeAll, afterAll, describe, vi } from "vitest";
(await import("node:module")).createRequire(import.meta.url)("node:sqlite"); // vite cannot resolve node:sqlite itself
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { profile } from "../lib/studio/model";
import { add, closeDb, db, get } from "../lib/studio/store";
import { latest, schemaVersion } from "../lib/studio/migrate";
import { saveBillingSettings } from "../lib/studio/billing/settings";
import { listPackages, savePackage, setPackageActive } from "../lib/studio/billing/packages";
import {
  acceptProposal, canTransition, createProposal, declineProposal, deleteProposal, duplicateProposal, getProposal, proposalByToken,
  revokeProposal, saveProposal, sendProposal, transitions, type ProposalStatus,
} from "../lib/studio/billing/proposals";
import {
  canInvoiceTransition, createInvoice, createInvoicesFromProposal, creditInvoice, deleteInvoice, getInvoice, issueInvoice,
  linkExpired, listCredits, listInvoices, markPaid, recordPayment, saveInvoice, voidInvoice,
} from "../lib/studio/billing/invoices";
import { dueRecurring, invoiceRecurring, listRecurring } from "../lib/studio/billing/recurring";
import { revenue } from "../lib/studio/billing/revenue";
import { FakePaymentProvider, manualProvider, setPaymentProvider } from "../lib/studio/billing/payment";
import { invoiceDoc, proposalDoc, renderPdf } from "../lib/studio/billing/documents";
import { billingGet, billingPost } from "../lib/studio/billing/api";
import { invoiceGet, proposalGet, proposalPost } from "../lib/studio/billing/public";

const dir = "exports/studio-p14-test-" + randomUUID();
const t0 = new Date("2026-06-10T12:00:00Z");
const at = (days: number) => new Date(t0.getTime() + days * 86_400_000);
let n = 0;
const lead = () => {
  const [id] = add([
    profile.parse({
      name: "Bill Business " + ++n, industry: "Dental", city: "Leeds", contact: "Alex",
      email: `b${n}@bill${n}.test`, phone: "+4478100001" + String(n).padStart(2, "0"), state: "Missing",
    }),
  ]);
  return id;
};
const set = (extra: object = {}) =>
  saveBillingSettings({
    currency: "USD", businessName: "Saad Studio", businessAddress: "1 High St, Leeds", taxLabel: "VAT", taxBps: 0,
    taxInclusive: false, depositBps: 5000, paymentInstructions: "Bank: 000", ...extra,
  });
let starter = "",
  care = "";
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] }); // "now" is the fixed t0 unless a test passes its own time
  vi.setSystemTime(t0);
  process.env.STUDIO_DIR = dir;
  process.env.STUDIO_PASSWORD = "p14-test-password-0123456789";
  set();
  starter = savePackage({ kind: "package", name: "Starter", scope: "5 page site", timeline: "2 weeks", price_minor: 99900, currency: "USD" }).id;
  care = savePackage({ kind: "maintenance", name: "Care plan", price_minor: 4900, currency: "USD" }).id;
});
afterAll(() => {
  vi.useRealTimers();
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});
/** a sent proposal for a fresh lead */
const sent = (opts: { packages?: string[]; tax?: number; inclusive?: boolean } = {}, now = t0) => {
  set({ taxBps: opts.tax ?? 0, taxInclusive: opts.inclusive ?? false });
  const lid = lead();
  const d = createProposal({ leadId: lid, packageIds: opts.packages ?? [starter] }, now);
  return { lid, p: sendProposal(d.id, now) };
};
const accept = (id: string, now = at(1)) => acceptProposal(id, { name: "Dr Jones", agreed: true, via: "client_link" }, now);

describe("migration", () => {
  test("version 40 applied and tables exist", () => {
    expect(schemaVersion(db())).toBe(latest);
    expect(latest).toBeGreaterThanOrEqual(40);
    for (const t of ["billing_packages", "proposals", "invoices", "payments", "credit_notes", "recurring_plans", "billing_counters", "billing_events"])
      expect(db().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(t)).toBeTruthy();
  });
});

describe("packages", () => {
  test("maintenance is monthly, retiring keeps history", () => {
    expect(listPackages().find((x) => x.id === care)!.interval).toBe("month");
    expect(listPackages().find((x) => x.id === starter)!.interval).toBe("");
    const tmp = savePackage({ kind: "addon", name: "Extra page", price_minor: 15000, currency: "USD" });
    setPackageActive(tmp.id, false);
    expect(listPackages(false).some((x) => x.id === tmp.id)).toBe(false);
    expect(() => createProposal({ leadId: lead(), packageIds: [tmp.id] })).toThrow(/retired/);
  });
  test("validation", () => {
    expect(() => savePackage({ kind: "package", name: "", price_minor: 1, currency: "USD" })).toThrow();
    expect(() => savePackage({ kind: "package", name: "X", price_minor: -1, currency: "USD" })).toThrow();
    expect(() => savePackage({ kind: "package", name: "X", price_minor: 1.5, currency: "USD" })).toThrow();
    expect(() => savePackage({ kind: "package", name: "X", price_minor: 1, currency: "ZZZ" })).toThrow();
  });
  test("mixed currencies in one proposal are refused", () => {
    const eur = savePackage({ kind: "addon", name: "EUR thing", price_minor: 100, currency: "EUR" }).id;
    expect(() => createProposal({ leadId: lead(), packageIds: [starter, eur] })).toThrow(/same currency/);
  });
});

describe("proposal status machine", () => {
  const all: ProposalStatus[] = ["draft", "sent", "viewed", "accepted", "declined", "expired", "revoked"];
  test("transition table", () => {
    for (const a of all) for (const b of all) expect(canTransition(a, b), `${a}->${b}`).toBe(transitions[a].includes(b));
    for (const final of ["accepted", "declined", "expired", "revoked"] as const) expect(transitions[final]).toEqual([]);
  });
  test("draft -> sent -> accepted, and the lead moves with it", () => {
    const { lid, p } = sent();
    expect(p.status).toBe("sent");
    expect(get(lid).stage).toBe("Proposal");
    expect(p.valid_until).toBe(new Date(t0.getTime() + 14 * 86_400_000).toISOString());
    expect(() => sendProposal(p.id)).toThrow(/already sent/);
    const a = acceptProposal(p.id, { name: "Dr Jones", agreed: true, ip: "203.0.113.9", via: "client_link" }, at(2));
    expect(a.status).toBe("accepted");
    expect(a.accepted_ip).toBe("203.0.113.9");
    expect(a.accepted_at).toBe(at(2).toISOString());
    expect(get(lid).stage).toBe("Won");
    expect(get(lid).events[0].text).toMatch(/accepted by Dr Jones/);
    expect(() => acceptProposal(p.id, { name: "Dr Jones", agreed: true, via: "owner" })).toThrow(/cannot become/);
    expect(() => declineProposal(p.id, "")).toThrow(/cannot become/);
    expect(() => revokeProposal(p.id)).toThrow(/cannot become/);
  });
  test("acceptance needs the box ticked and a real name", () => {
    const { p } = sent();
    expect(() => acceptProposal(p.id, { name: "Dr Jones", agreed: false, via: "client_link" })).toThrow(/Tick/);
    expect(() => acceptProposal(p.id, { name: "J", agreed: true, via: "client_link" })).toThrow();
    expect(getProposal(p.id).status).toBe("sent");
  });
  test("expiry: a proposal past its date cannot be accepted", () => {
    const { p } = sent();
    expect(getProposal(p.id, at(13)).status).toBe("sent");
    expect(getProposal(p.id, at(14)).status).toBe("expired");
    expect(() => accept(p.id, at(15))).toThrow(/cannot become/);
    expect(proposalByToken(getProposal(p.id).token, at(20))!.status).toBe("expired");
  });
  test("declined and revoked", () => {
    const a = sent().p;
    expect(declineProposal(a.id, "Too expensive").status).toBe("declined");
    expect(getProposal(a.id).decline_reason).toBe("Too expensive");
    const b = sent().p;
    expect(revokeProposal(b.id).status).toBe("revoked");
    expect(() => accept(b.id)).toThrow();
  });
  test("sent proposals are frozen (code and database trigger) and can be duplicated", () => {
    const { p } = sent();
    expect(() => saveProposal(p.id, { ...p })).toThrow(/draft/);
    expect(() => db().prepare("UPDATE proposals SET total_minor=1 WHERE id=?").run(p.id)).toThrow(/cannot be edited/);
    expect(() => db().prepare("DELETE FROM proposals WHERE id=?").run(p.id)).toThrow(/only draft/);
    expect(() => deleteProposal(p.id)).toThrow(/draft/);
    const copy = duplicateProposal(p.id);
    expect(copy.status).toBe("draft");
    expect(copy.id).not.toBe(p.id);
    expect(copy.token).not.toBe(p.token);
    expect(copy.total_minor).toBe(p.total_minor);
    deleteProposal(copy.id);
  });
  test("do-not-contact leads cannot be sent a proposal", () => {
    const lid = lead();
    const d = createProposal({ leadId: lid, packageIds: [starter] });
    const l = get(lid);
    l.blocked = true;
    db().prepare("UPDATE leads SET body=? WHERE id=?").run(JSON.stringify(l), lid);
    expect(() => sendProposal(d.id)).toThrow(/do not contact/);
  });
});

describe("proposal totals and payment schedule", () => {
  test("package + maintenance: one-off total and monthly are separate", () => {
    set({ taxBps: 0 });
    const p = createProposal({ leadId: lead(), packageIds: [starter, care] });
    expect(p.total_minor).toBe(99900);
    expect(p.monthly_minor).toBe(4900);
    expect(p.milestones).toEqual([{ label: "Deposit", bps: 5000 }, { label: "Final payment", bps: 5000 }]);
  });
  test("discount + exclusive tax", () => {
    set({ taxBps: 825, taxLabel: "Sales tax" });
    const d = createProposal({ leadId: lead(), packageIds: [starter] });
    const p = saveProposal(d.id, {
      title: "t", currency: "USD", lines: d.lines, discount: { kind: "percent", value: 1000 }, tax_bps: 825, tax_label: "Sales tax",
      tax_inclusive: false, scope: "s", timeline: "t", terms: "", contract_text: "", milestones: d.milestones, valid_days: 14,
    });
    // 999.00 less 10% = 899.10; tax 8.25% = 74.17575 -> 74.18; total 973.28
    expect([p.subtotal_minor, p.discount_minor, p.tax_minor, p.total_minor]).toEqual([99900, 9990, 7418, 97328]);
  });
  test("milestones must add up to 100% and edits recompute", () => {
    const d = createProposal({ leadId: lead(), packageIds: [starter] });
    const base = { title: "t", currency: "USD", lines: d.lines, discount: { kind: "none" }, tax_bps: 0, tax_label: "", tax_inclusive: false, scope: "", timeline: "", terms: "", contract_text: "", valid_days: 14 };
    expect(() => saveProposal(d.id, { ...base, milestones: [{ label: "A", bps: 4000 }, { label: "B", bps: 5000 }] })).toThrow(/100%/);
    const s = saveProposal(d.id, { ...base, lines: [{ ...d.lines[0], qty: 2 }], milestones: [{ label: "All", bps: 10000 }] });
    expect(s.total_minor).toBe(199800);
    expect(() => saveProposal(d.id, { ...base, lines: [], milestones: [{ label: "All", bps: 10000 }] })).toThrow();
    expect(() => saveProposal(d.id, { ...base, lines: [{ ...d.lines[0], unit_minor: 0 }], milestones: [{ label: "All", bps: 10000 }] })).toThrow(/above zero/);
  });
  test("cannot send an empty proposal", () => {
    const d = createProposal({ leadId: lead(), packageIds: [] });
    expect(() => sendProposal(d.id)).toThrow(/priced lines/);
  });
});

describe("invoices from an accepted proposal", () => {
  test("milestone invoices add up to the proposal total exactly (odd amounts, tax)", () => {
    const odd = savePackage({ kind: "package", name: "Odd", price_minor: 100001, currency: "USD" }).id;
    const { p } = sent({ packages: [odd], tax: 1250 });
    expect(p.total_minor).toBe(112501); // 100001 + 12500.125 -> 12500
    const acc = accept(p.id);
    const invs = listInvoices({ proposalId: acc.id });
    expect(invs).toHaveLength(2);
    expect(invs.every((i) => i.status === "draft" && i.number === null)).toBe(true);
    expect(invs.reduce((a, i) => a + i.total_minor, 0)).toBe(p.total_minor);
    expect(invs.reduce((a, i) => a + i.tax_minor, 0)).toBe(p.tax_minor);
    for (const i of invs) expect(i.subtotal_minor + i.tax_minor).toBe(i.total_minor);
    expect(createInvoicesFromProposal(acc.id)).toHaveLength(2); // idempotent
    expect(listInvoices({ proposalId: acc.id })).toHaveLength(2);
  });
  test("inclusive tax proposals still sum to the total", () => {
    const { p } = sent({ tax: 2000, inclusive: true });
    const acc = accept(p.id);
    expect(listInvoices({ proposalId: acc.id }).reduce((a, i) => a + i.total_minor, 0)).toBe(99900);
    expect(acc.tax_minor).toBe(99900 - Math.round(99900 / 1.2));
  });
  test("maintenance line becomes a recurring plan with a reminder", () => {
    const { p } = sent({ packages: [starter, care] });
    acceptProposal(p.id, { name: "Dr Jones", agreed: true, via: "client_link" }, t0);
    const plan = listRecurring().find((r) => r.proposal_id === p.id)!;
    expect(plan.next_due).toBe("2026-07-10");
    expect(plan.amount_minor).toBe(4900);
    expect(dueRecurring(at(10)).some((r) => r.id === plan.id)).toBe(false);
    expect(dueRecurring(at(30)).some((r) => r.id === plan.id)).toBe(true);
    const inv = invoiceRecurring(plan.id, at(30));
    expect([inv.status, inv.kind, inv.total_minor]).toEqual(["draft", "maintenance", 4900]);
    expect(listRecurring().find((r) => r.id === plan.id)!.next_due).toBe("2026-08-10");
  });
});

describe("invoice numbering and immutability", () => {
  const drafts = (now = at(1)) => {
    const { p } = sent();
    accept(p.id, now);
    return listInvoices({ proposalId: p.id });
  };
  test("numbers are sequential and never reused after void", () => {
    const [a, b] = drafts();
    const first = issueInvoice(a.id, {}, at(1));
    const second = issueInvoice(b.id, {}, at(1));
    const na = Number(first.number!.split("-")[1]);
    expect(first.number).toMatch(/^INV-\d{4}$/);
    expect(Number(second.number!.split("-")[1])).toBe(na + 1);
    voidInvoice(second.id, "issued by mistake", at(1));
    const third = issueInvoice(drafts()[0].id, {}, at(1));
    expect(Number(third.number!.split("-")[1])).toBe(na + 2); // the voided number is not recycled
    expect(getInvoice(second.id).number).toBe(second.number);
  });
  test("drafts have no number and can be deleted; issued ones cannot", () => {
    const [a, b] = drafts();
    expect(a.number).toBeNull();
    deleteInvoice(a.id);
    expect(() => getInvoice(a.id)).toThrow();
    const i = issueInvoice(b.id, {}, at(1));
    expect(() => deleteInvoice(i.id)).toThrow(/cannot be deleted/);
    expect(() => db().prepare("DELETE FROM invoices WHERE id=?").run(i.id)).toThrow(/only draft/);
  });
  test("issued invoice amounts, dates, number and lines are frozen by the database", () => {
    const i = issueInvoice(drafts()[0].id, {}, at(1));
    for (const col of ["total_minor=1", "subtotal_minor=1", "tax_minor=1", "number='X-1'", "seq=999", "lines='[]'", "due_date='2030-01-01'", "currency='EUR'", "token='x'", "client='{}'"])
      expect(() => db().prepare(`UPDATE invoices SET ${col} WHERE id=?`).run(i.id), col).toThrow(/immutable/);
    const s = saveInvoice(i.id, { payment_link: "https://pay.example.test/1", notes: "Thanks" }, at(2));
    expect(s.payment_link).toBe("https://pay.example.test/1");
    expect(s.total_minor).toBe(i.total_minor);
    saveInvoice(i.id, { lines: [{ description: "x", qty: 1, unit_minor: 1 }] }, at(2));
    expect(getInvoice(i.id).lines).toEqual(i.lines); // line input is ignored once issued
  });
  test("the counter cannot move backwards or be deleted", () => {
    expect(() => db().prepare("UPDATE billing_counters SET next=1 WHERE name='invoice'").run()).toThrow(/never reused/);
    expect(() => db().prepare("DELETE FROM billing_counters").run()).toThrow(/never reused/);
  });
  test("issuing needs a business name and snapshots seller, client and payment text", () => {
    const a = drafts()[0];
    set({ businessName: "" });
    expect(() => issueInvoice(a.id, {}, at(1))).toThrow(/business name/);
    set({ businessName: "Saad Studio", paymentLink: "https://pay.example.test/default" });
    const i = issueInvoice(a.id, {}, at(1));
    expect(i.seller.name).toBe("Saad Studio");
    expect(i.client.name).toMatch(/Bill Business/);
    expect(i.payment_instructions).toBe("Bank: 000");
    expect(i.payment_link).toBe("https://pay.example.test/default");
    expect(i.issue_date).toBe("2026-06-11");
    expect(i.due_date).toBe("2026-06-18");
    set({ businessName: "Renamed", paymentLink: "" });
    expect(getInvoice(i.id).seller.name).toBe("Saad Studio"); // later settings do not rewrite issued invoices
    set({ businessName: "Saad Studio" });
  });
  test("a standalone invoice recomputes while draft; milestone amounts are fixed", () => {
    const m = drafts()[0];
    expect(m.fixed_amounts).toBe(true);
    saveInvoice(m.id, { lines: [{ description: "x", qty: 9, unit_minor: 9 }], label: "Renamed" });
    expect(getInvoice(m.id).total_minor).toBe(m.total_minor);
    expect(getInvoice(m.id).label).toBe("Renamed");
    set({ taxBps: 1000 });
    const s = createInvoice({ leadId: lead(), label: "Extra page", lines: [{ description: "Extra page", qty: 2, unit_minor: 5000 }] });
    expect([s.subtotal_minor, s.tax_minor, s.total_minor]).toEqual([10000, 1000, 11000]);
    const s2 = saveInvoice(s.id, { lines: [{ description: "Extra page", qty: 3, unit_minor: 5000 }], discount: { kind: "fixed", value: 500 } });
    expect([s2.subtotal_minor, s2.discount_minor, s2.tax_minor, s2.total_minor]).toEqual([15000, 500, 1450, 15950]);
    set({ taxBps: 0 });
  });
});

describe("payments, void and credit notes", () => {
  const fresh = () => issueInvoice(createInvoice({ leadId: lead(), lines: [{ description: "Work", qty: 1, unit_minor: 10000 }] }).id, {}, t0);
  test("status transitions table", () => {
    expect(canInvoiceTransition("draft", "issued")).toBe(true);
    expect(canInvoiceTransition("paid", "issued")).toBe(false);
    expect(canInvoiceTransition("void", "paid")).toBe(false);
    expect(canInvoiceTransition("issued", "void")).toBe(true);
    expect(canInvoiceTransition("partial", "void")).toBe(false);
  });
  test("partial then full payment; overpay and double pay are refused", () => {
    const i = fresh();
    const part = recordPayment(i.id, { amount_minor: 4000, method: "bank", paid_on: "2026-06-12", reference: "TX1" }, t0);
    expect([part.status, part.paid_minor, part.balance_minor]).toEqual(["partial", 4000, 6000]);
    expect(() => recordPayment(i.id, { amount_minor: 6001, paid_on: "2026-06-12" })).toThrow(/more than the balance/);
    expect(() => recordPayment(i.id, { amount_minor: 0, paid_on: "2026-06-12" })).toThrow();
    const done = markPaid(i.id, { method: "wallet" }, at(2));
    expect([done.status, done.paid_minor, done.balance_minor]).toEqual(["paid", 10000, 0]);
    expect(done.paid_at).toBe(at(2).toISOString());
    expect(() => markPaid(i.id)).toThrow(/cannot take a payment/);
    expect(() => voidInvoice(i.id, "oops")).toThrow(/cannot be voided/);
  });
  test("payments are append-only", () => {
    const i = fresh();
    markPaid(i.id, {}, t0);
    expect(() => db().prepare("UPDATE payments SET amount_minor=1 WHERE invoice_id=?").run(i.id)).toThrow(/append-only/);
    expect(() => db().prepare("DELETE FROM payments WHERE invoice_id=?").run(i.id)).toThrow(/append-only/);
  });
  test("void: only unpaid issued invoices, needs a reason, keeps its number", () => {
    const i = fresh();
    expect(() => voidInvoice(i.id, "")).toThrow();
    const v = voidInvoice(i.id, "Wrong client", at(1));
    expect([v.status, v.number, v.balance_minor]).toEqual(["void", i.number, 0]);
    expect(() => recordPayment(i.id, { amount_minor: 1, paid_on: "2026-06-12" })).toThrow();
    const p = fresh();
    recordPayment(p.id, { amount_minor: 1000, paid_on: "2026-06-12" });
    expect(() => voidInvoice(p.id, "x")).toThrow(/cannot be voided|credit note/);
  });
  test("credit notes reduce the balance, are numbered, and cannot exceed the total", () => {
    const i = fresh();
    const c1 = creditInvoice(i.id, 2500, "Goodwill", at(1));
    expect([c1.credited_minor, c1.balance_minor, c1.status]).toEqual([2500, 7500, "issued"]);
    expect(listCredits(i.id)[0].number).toMatch(/^CN-\d{4}$/);
    expect(() => creditInvoice(i.id, 7501, "too much")).toThrow(/more than the/);
    expect(() => creditInvoice(i.id, 100, "")).toThrow();
    const rest = creditInvoice(i.id, 7500, "Cancelled", at(2));
    expect([rest.balance_minor, rest.status]).toEqual([0, "credited"]);
    expect(() => db().prepare("UPDATE credit_notes SET amount_minor=1").run()).toThrow(/append-only/);
    const p = fresh();
    markPaid(p.id);
    const cp = creditInvoice(p.id, 1000, "Partial refund owed", at(1));
    expect([cp.status, cp.credited_minor]).toEqual(["paid", 1000]);
    expect(() => creditInvoice(p.id, 9001, "x")).toThrow(/more than the invoice total/);
    const nums = [listCredits(i.id)[0].number, listCredits(p.id)[0].number].map((x) => Number(x.split("-")[1]));
    expect(nums[1]).toBeGreaterThan(nums[0]);
  });
  test("overdue is derived from the due date", () => {
    const i = fresh();
    expect(getInvoice(i.id, at(5)).overdue).toBe(false);
    expect(getInvoice(i.id, at(9)).overdue).toBe(true);
    markPaid(i.id);
    expect(getInvoice(i.id, at(30)).overdue).toBe(false);
  });
});

describe("revenue", () => {
  const usd = () => revenue(t0).currencies.find((c) => c.currency === "USD")!;
  test("pipeline, won, average deal, time to close", () => {
    const base = usd();
    const { p: open } = sent({}, t0);
    expect(usd().pipelineMinor - base.pipelineMinor).toBe(open.total_minor);
    const { p: won } = sent({}, t0);
    accept(won.id, at(4));
    const r = usd();
    expect(r.wonMinor - base.wonMinor).toBe(won.total_minor);
    expect(r.wonCount).toBe(base.wonCount + 1);
    expect(Number.isInteger(r.avgDealMinor) && r.avgDealMinor > 0).toBe(true);
    const x = revenue(t0);
    expect(x.daysSentToAccepted).not.toBeNull();
    expect(x.daysToClose).not.toBeNull();
  });
  test("currencies are never mixed", () => {
    const eur = savePackage({ kind: "package", name: "Euro site", price_minor: 50000, currency: "EUR" }).id;
    sent({ packages: [eur] });
    expect(revenue(t0).currencies.some((c) => c.currency === "EUR" && c.pipelineMinor === 50000)).toBe(true);
  });
});

describe("payment provider seam", () => {
  test("manual provider needs a configured link; the fake never touches a network", async () => {
    set({ paymentLink: "" });
    await expect(manualProvider.createLink({ invoiceNumber: "X", amountMinor: 1, currency: "USD", description: "" })).rejects.toThrow(/payment link/);
    const fake = new FakePaymentProvider();
    setPaymentProvider(fake);
    const i = issueInvoice(createInvoice({ leadId: lead(), lines: [{ description: "w", qty: 1, unit_minor: 5000 }] }).id, {}, t0);
    const r = await billingPost({ op: "invoice-link", id: i.id });
    expect(r.link).toBe(`https://pay.example.test/${i.number}`);
    expect(fake.calls).toHaveLength(1);
    expect(getInvoice(i.id).payment_link).toBe(r.link);
    setPaymentProvider();
  });
});

describe("documents and PDF", () => {
  const textOf = (pdf: Buffer) => [...pdf.toString("latin1").matchAll(/\((.*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1"));
  const stable = (l: string) => l.replace(/\d{4}-\d{2}-\d{2}/g, "<date>").replace(/(INV|CN)-\d{4}/g, "$1-0000");
  test("proposal PDF is structurally valid and its text matches the snapshot", () => {
    set({ taxBps: 1000, taxLabel: "VAT", taxInclusive: false, termsText: "Payment within 7 days." });
    const d = createProposal({ leadId: lead(), packageIds: [starter, care], title: "Website proposal for Snapshot Dental" }, t0);
    const p = sendProposal(d.id, t0);
    const pdf = renderPdf(proposalDoc({ ...p, client: { name: "Snapshot Dental", contact: "Alex" } }));
    const s = pdf.toString("latin1");
    expect(s.startsWith("%PDF-1.4")).toBe(true);
    expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
    const xrefAt = s.indexOf("xref\n");
    const offs = [...s.slice(xrefAt).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
    offs.forEach((o, k) => expect(s.slice(o, o + 12)).toMatch(new RegExp(`^${k + 1} 0 obj`)));
    expect(Number(/startxref\n(\d+)/.exec(s)![1])).toBe(xrefAt);
    expect(textOf(pdf).map(stable)).toMatchSnapshot();
    set({ taxBps: 0, taxLabel: "", termsText: "" });
  });
  test("invoice PDF text snapshot with payments, credits and characters outside Latin-1", () => {
    const i = issueInvoice(
      createInvoice({
        leadId: lead(), label: "Café “menu” redesign — phase 1",
        lines: [{ description: "Design (50%)", qty: 1, unit_minor: 125050 }, { description: "Extra page ₹ (test)", qty: 2, unit_minor: 15000 }],
      }).id,
      {},
      t0,
    );
    recordPayment(i.id, { amount_minor: 50000, method: "bank", paid_on: "2026-06-11" }, t0);
    creditInvoice(i.id, 1000, "Goodwill", t0);
    const cur = getInvoice(i.id, t0);
    expect(cur.balance_minor).toBe(155050 - 50000 - 1000);
    expect(textOf(renderPdf(invoiceDoc({ ...cur, client: { name: "Snapshot Dental" } }))).map(stable)).toMatchSnapshot();
  });
  test("long documents paginate", () => {
    const lines = Array.from({ length: 40 }, (_, k) => ({ description: `Line ${k} ` + "a long description of the work involved ".repeat(4), qty: 1, unit_minor: 100 }));
    const i = issueInvoice(createInvoice({ leadId: lead(), lines }).id, {}, t0);
    expect(Number(/\/Count (\d+)/.exec(renderPdf(invoiceDoc(i)).toString("latin1"))![1])).toBeGreaterThan(1);
  });
});

describe("public pages", () => {
  const form = (token: string, fields: Record<string, string>, origin = "http://studio.test") =>
    new Request(`http://studio.test/q/${token}`, {
      method: "POST",
      headers: { origin, host: "studio.test", "x-forwarded-for": "198.51.100.7, 10.0.0.1" },
      body: new URLSearchParams(fields),
    });
  test("unknown, malformed and draft tokens all look the same: 404", () => {
    for (const t of ["x", "0".repeat(48), "f".repeat(48)]) {
      expect(proposalGet(t, []).status).toBe(404);
      expect(invoiceGet(t, []).status).toBe(404);
    }
    const d = createProposal({ leadId: lead(), packageIds: [starter] });
    expect(proposalGet(d.token, []).status).toBe(404);
    const inv = createInvoice({ leadId: lead(), lines: [{ description: "x", qty: 1, unit_minor: 100 }] });
    expect(invoiceGet(getInvoice(inv.id).token, []).status).toBe(404);
  });
  test("viewing marks viewed; the page shows only this proposal", async () => {
    const { lid, p } = sent();
    const other = get(lead());
    const res = proposalGet(p.token, []);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Accept proposal");
    expect(html).toContain("not a qualified or advanced electronic signature");
    expect(html).not.toContain(get(lid).profile.email); // not even the client's own email address is printed
    expect(html).not.toContain(other.profile.name);
    expect(html).not.toContain(other.profile.email);
    expect(getProposal(p.id).status).toBe("viewed");
    expect(getProposal(p.id).viewed_at).not.toBeNull();
    expect(res.headers.get("x-robots-tag")).toMatch(/noindex/);
    expect(res.headers.get("cache-control")).toMatch(/no-store/);
    expect(proposalGet(p.token, ["pdf"]).headers.get("content-type")).toBe("application/pdf");
    expect(proposalGet(p.token, ["x"]).status).toBe(404);
    expect(proposalGet(p.token, ["pdf", "x"]).status).toBe(404);
  });
  test("accepting records name, time and IP, creates draft invoices; the page lists only issued ones", async () => {
    const { p } = sent();
    expect((await proposalPost(form(p.token, { intent: "accept", name: "Dr Jones" }), p.token, [])).status).toBe(400);
    expect(getProposal(p.id).status).toBe("sent");
    expect((await proposalPost(form(p.token, { intent: "accept", name: "Dr Jones", agree: "yes" }), p.token, [])).status).toBe(200);
    const a = getProposal(p.id);
    expect([a.status, a.accepted_name, a.accepted_ip, a.accepted_via]).toEqual(["accepted", "Dr Jones", "198.51.100.7", "client_link"]);
    expect(await proposalGet(p.token, []).text()).not.toContain("Your invoices");
    const [first] = listInvoices({ proposalId: p.id });
    const issued = issueInvoice(first.id, {}, t0);
    const html = await proposalGet(p.token, []).text();
    expect(html).toContain(issued.number!);
    expect(html).toContain(`/i/${issued.token}`);
    expect((await proposalPost(form(p.token, { intent: "accept", name: "Dr Jones", agree: "yes" }), p.token, [])).status).toBe(400);
  });
  test("cross-site posts are refused; decline works; expired and revoked pages", async () => {
    const { p } = sent();
    expect((await proposalPost(form(p.token, { intent: "accept", name: "Dr Jones", agree: "yes" }, "http://evil.test"), p.token, [])).status).toBe(400);
    expect(getProposal(p.id).status).toBe("sent");
    expect((await proposalPost(form(p.token, { intent: "decline", reason: "Not now" }), p.token, [])).status).toBe(410);
    expect(getProposal(p.id).status).toBe("declined");
    const r = sent().p;
    revokeProposal(r.id);
    expect(proposalGet(r.token, []).status).toBe(404);
    const e = sent().p;
    db().prepare("UPDATE proposals SET valid_until='2000-01-01T00:00:00.000Z' WHERE id=?").run(e.id);
    const res = proposalGet(e.token, []);
    expect(res.status).toBe(410);
    expect(await res.text()).toContain("expired");
  });
  test("invoice page, PDF, expiry, and no payment instructions once paid", async () => {
    set({ paymentLink: "", paymentInstructions: "Bank: 000", invoiceLinkDays: 30 });
    const i = issueInvoice(createInvoice({ leadId: lead(), lines: [{ description: "w", qty: 1, unit_minor: 5000 }] }).id, {}, new Date());
    const html = await invoiceGet(i.token, []).text();
    expect(html).toContain(i.number!);
    expect(html).toContain("How to pay");
    expect(html).toContain("Bank: 000");
    expect(invoiceGet(i.token, ["pdf"]).headers.get("content-type")).toBe("application/pdf");
    markPaid(i.id);
    const paid = await invoiceGet(i.token, []).text();
    expect(paid).not.toContain("How to pay");
    db().prepare("UPDATE invoices SET link_expires='2000-01-01' WHERE id=?").run(i.id);
    expect(invoiceGet(i.token, []).status).toBe(410);
    expect(linkExpired(getInvoice(i.id))).toBe(true);
  });
  test("html escapes owner-entered text", async () => {
    const d = createProposal({ leadId: lead(), packageIds: [starter], title: "<script>alert(1)</script>" });
    sendProposal(d.id);
    const html = await proposalGet(d.token, []).text();
    expect(html).not.toContain("<script>alert(1)");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("owner API", () => {
  test("package -> proposal -> accept -> invoice -> mark paid through the API ops", async () => {
    set({ taxBps: 0, depositBps: 5000 });
    const pk = await billingPost({ op: "package-save", package: { kind: "package", name: "Business", price_minor: 250000, currency: "USD", timeline: "4 weeks", scope: "10 pages" } });
    const pr = await billingPost({ op: "proposal-create", leadId: lead(), packageIds: [pk.id] });
    const sentRes = await billingPost({ op: "proposal-send", id: pr.id }, "http://studio.test");
    expect(sentRes.link).toMatch(/^http:\/\/studio\.test\/q\/[a-f0-9]{48}$/);
    await billingPost({ op: "proposal-accept", id: pr.id, name: "Dr Jones", agreed: true });
    const g = billingGet(new URLSearchParams({ proposal: String(pr.id) }), "http://studio.test") as unknown as { invoices: { id: string }[]; proposal: { token?: string } };
    expect(g.invoices).toHaveLength(2);
    expect(g.proposal.token).toBeUndefined(); // the bearer token travels only inside the link of a sent proposal
    const issued = await billingPost({ op: "invoice-issue", id: g.invoices[0].id }, "http://studio.test");
    expect(issued.link).toMatch(/\/i\/[a-f0-9]{48}$/);
    await billingPost({ op: "invoice-mark-paid", id: g.invoices[0].id, payment: { method: "bank" } });
    expect(getInvoice(g.invoices[0].id).status).toBe("paid");
    await expect(billingPost({ op: "nope" })).rejects.toThrow();
    await expect(billingPost({ op: "invoice-void", id: g.invoices[0].id, reason: "x" })).rejects.toThrow();
  });
  test("the existing pitch fields on leads are untouched", () => {
    const lid = lead();
    const before = JSON.stringify(get(lid).share ?? null);
    sendProposal(createProposal({ leadId: lid, packageIds: [starter] }).id);
    expect(JSON.stringify(get(lid).share ?? null)).toBe(before);
    expect(get(lid).paid).toBeUndefined();
  });
  test("lead search for the proposal picker", () => {
    expect((billingGet(new URLSearchParams({ leads: "Bill Bus" })) as unknown as { leads: unknown[] }).leads.length).toBeGreaterThan(0);
    expect((billingGet(new URLSearchParams({ leads: "%" })) as unknown as { leads: unknown[] }).leads).toHaveLength(0);
  });
});
