import { z } from "zod";
import { db, get } from "../store";
import { getBillingSettings, saveBillingSettings } from "./settings";
import { listPackages, savePackage, setPackageActive } from "./packages";
import {
  acceptProposal,
  createProposal,
  declineProposal,
  deleteProposal,
  duplicateProposal,
  getProposal,
  listProposals,
  revokeProposal,
  saveProposal,
  sendProposal,
  type Proposal,
} from "./proposals";
import {
  createInvoice,
  createInvoicesFromProposal,
  creditInvoice,
  deleteInvoice,
  getInvoice,
  issueInvoice,
  listCredits,
  listInvoices,
  listPayments,
  markPaid,
  recordPayment,
  saveInvoice,
  voidInvoice,
  type Invoice,
} from "./invoices";
import { dueRecurring, invoiceRecurring, listRecurring, stopRecurring } from "./recurring";
import { revenue } from "./revenue";
import { eventsFor } from "./events";
import { paymentProvider } from "./payment";
import { CURRENCIES } from "./money";

const leadName = (id: string) => {
  try {
    return get(id).profile.name;
  } catch {
    return "(removed lead)";
  }
};
const sum = (p: Proposal, origin: string) => ({ ...p, lead_name: leadName(p.lead_id), link: `${origin}/q/${p.token}`, token: undefined });
const inv = (i: Invoice, origin: string) => ({ ...i, lead_name: leadName(i.lead_id), link: i.status === "draft" ? "" : `${origin}/i/${i.token}`, token: undefined });

export function billingGet(q: URLSearchParams, origin = "") {
  const out: Record<string, unknown> = {
    settings: getBillingSettings(),
    currencies: Object.keys(CURRENCIES),
    provider: paymentProvider().name,
  };
  const view = q.get("view") ?? "overview";
  const pid = q.get("proposal");
  const iid = q.get("invoice");
  if (pid) {
    const p = getProposal(pid);
    out.proposal = sum(p, origin);
    out.events = eventsFor("proposal", pid);
    out.invoices = listInvoices({ proposalId: pid }).map((i) => inv(i, origin));
    out.packages = listPackages(false);
    return out;
  }
  if (iid) {
    const i = getInvoice(iid);
    out.invoice = inv(i, origin);
    out.payments = listPayments(iid);
    out.credits = listCredits(iid);
    out.events = eventsFor("invoice", iid);
    return out;
  }
  const lq = q.get("leads");
  if (lq !== null) {
    out.leads = db()
      .prepare("SELECT id,name,city,stage FROM leads_index WHERE name LIKE ? ESCAPE '\\' ORDER BY name LIMIT 10")
      .all("%" + lq.replace(/[\\%_]/g, "\\$&") + "%");
    return out;
  }
  if (view === "overview") {
    out.revenue = revenue();
    out.reminders = dueRecurring();
    out.recurring = listRecurring();
    out.counts = {
      proposals: listProposals().length,
      invoices: listInvoices().length,
    };
  }
  if (view === "packages") out.packages = listPackages();
  if (view === "proposals") {
    const s = q.get("status") ?? "";
    out.proposals = listProposals({ status: s || undefined }).map((p) => sum(p, origin));
  }
  if (view === "invoices") {
    const s = q.get("status") ?? "";
    out.invoices = listInvoices({ status: s || undefined }).map((i) => inv(i, origin));
  }
  if (q.get("lead")) {
    const l = q.get("lead")!;
    out.proposals = listProposals({ leadId: l }).map((p) => sum(p, origin));
    out.invoices = listInvoices({ leadId: l }).map((i) => inv(i, origin));
  }
  return out;
}

const id = (b: Record<string, unknown>, k = "id") => z.string().min(1).max(80).parse(b[k]);
/** Owner actions. Every op returns a short message; the UI refetches what it shows. */
export async function billingPost(b: Record<string, unknown>, origin = "") {
  const op = z.string().parse(b.op);
  switch (op) {
    case "settings": {
      saveBillingSettings(b.settings);
      return { message: "Billing settings saved" };
    }
    case "package-save": {
      const p = savePackage(b.package);
      return { message: `“${p.name}” saved`, id: p.id };
    }
    case "package-active": {
      setPackageActive(id(b), z.boolean().parse(b.active));
      return { message: b.active ? "Package is available again" : "Package retired. Existing proposals keep their copy." };
    }
    case "proposal-create": {
      const p = createProposal({ leadId: z.string().parse(b.leadId), packageIds: z.array(z.string()).max(20).optional().parse(b.packageIds), title: typeof b.title === "string" ? b.title : undefined });
      return { message: "Draft proposal created", id: p.id };
    }
    case "proposal-save": {
      const p = saveProposal(id(b), b.proposal);
      return { message: "Draft saved", id: p.id };
    }
    case "proposal-send": {
      const p = sendProposal(id(b));
      return { message: "Proposal is ready to share. Nothing was emailed: copy the link and send it yourself.", id: p.id, link: `${origin}/q/${p.token}` };
    }
    case "proposal-accept": {
      const p = acceptProposal(id(b), { name: z.string().parse(b.name), agreed: b.agreed === true, via: "owner" });
      return { message: `Recorded as accepted by ${p.accepted_name}. Draft invoices were created.`, id: p.id };
    }
    case "proposal-decline": {
      declineProposal(id(b), typeof b.reason === "string" ? b.reason : "");
      return { message: "Marked as declined" };
    }
    case "proposal-revoke": {
      revokeProposal(id(b));
      return { message: "Proposal withdrawn. Its link no longer opens." };
    }
    case "proposal-duplicate": {
      const p = duplicateProposal(id(b));
      return { message: "A new draft copy was created", id: p.id };
    }
    case "proposal-delete": {
      deleteProposal(id(b));
      return { message: "Draft deleted" };
    }
    case "invoices-from-proposal": {
      const list = createInvoicesFromProposal(id(b));
      return { message: list.length ? `${list.length} draft invoice${list.length === 1 ? "" : "s"} ready` : "Nothing to invoice" };
    }
    case "invoice-create": {
      const i = createInvoice({ leadId: z.string().parse(b.leadId), label: typeof b.label === "string" ? b.label : "", lines: b.lines, discount: b.discount, currency: typeof b.currency === "string" ? b.currency : undefined });
      return { message: "Draft invoice created", id: i.id };
    }
    case "invoice-save": {
      saveInvoice(id(b), b.invoice);
      return { message: "Saved" };
    }
    case "invoice-issue": {
      const i = issueInvoice(id(b), { dueDate: typeof b.dueDate === "string" ? b.dueDate : undefined });
      return { message: `Issued as ${i.number}. Amounts are now locked.`, id: i.id, link: `${origin}/i/${i.token}` };
    }
    case "invoice-payment": {
      const i = recordPayment(id(b), b.payment);
      return { message: i.status === "paid" ? `${i.number} is paid in full` : `Payment recorded. ${i.number} still has a balance.`, id: i.id };
    }
    case "invoice-mark-paid": {
      const i = markPaid(id(b), (b.payment as object) ?? {});
      return { message: `${i.number} marked as paid`, id: i.id };
    }
    case "invoice-void": {
      const i = voidInvoice(id(b), z.string().parse(b.reason));
      return { message: `${i.number} voided. The number stays used.`, id: i.id };
    }
    case "invoice-credit": {
      const i = creditInvoice(id(b), z.number().int().parse(b.amountMinor), z.string().parse(b.reason));
      return { message: `Credit note added to ${i.number}`, id: i.id };
    }
    case "invoice-delete": {
      deleteInvoice(id(b));
      return { message: "Draft deleted" };
    }
    case "invoice-link": {
      // manual provider by default: uses the pasted default link. A real provider would be plugged in via setPaymentProvider.
      const i = getInvoice(id(b));
      const link = await paymentProvider().createLink({ invoiceNumber: i.number ?? i.id, amountMinor: i.balance_minor, currency: i.currency, description: i.label });
      saveInvoice(i.id, { payment_link: link.url });
      return { message: "Payment link added", link: link.url };
    }
    case "recurring-invoice": {
      const i = invoiceRecurring(id(b));
      return { message: "Draft invoice created for this period", id: i.id };
    }
    case "recurring-stop": {
      stopRecurring(id(b));
      return { message: "Maintenance reminders stopped" };
    }
    default:
      throw Error("Unknown action");
  }
}
