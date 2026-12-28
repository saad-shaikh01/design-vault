import { deny, operator } from "../../../../../lib/studio/auth";
import { response } from "../../../../../lib/studio/http";
import { invoiceDoc, proposalDoc, renderPdf } from "../../../../../lib/studio/billing/documents";
import { getInvoice } from "../../../../../lib/studio/billing/invoices";
import { getProposal } from "../../../../../lib/studio/billing/proposals";

/** Owner-only PDF of any proposal or invoice, drafts included (for review before sharing). */
export function GET(r: Request) {
  if (!operator(r)) {
    const d = deny(r);
    return response(d.status === 403 ? "Not allowed for your role" : "Sign in as owner", "text/plain", "", d.status);
  }
  try {
    const q = new URL(r.url).searchParams;
    const p = q.get("proposal");
    const i = q.get("invoice");
    if (p) return response(new Uint8Array(renderPdf(proposalDoc(getProposal(p)))), "application/pdf");
    if (i) return response(new Uint8Array(renderPdf(invoiceDoc(getInvoice(i)))), "application/pdf");
  } catch {
    /* fall through */
  }
  return response("Not found", "text/plain", "", 404);
}
