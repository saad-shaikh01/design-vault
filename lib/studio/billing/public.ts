import { response, localPost, limited } from "../http";
import { acceptProposal, declineProposal, markViewed, proposalByToken, validToken } from "./proposals";
import { invoiceByToken, linkExpired, listInvoices } from "./invoices";
import { CONTRACT_NOTICE, docBody, esc, invoiceDoc, page, proposalDoc, renderPdf } from "./documents";

const notFound = () =>
  response(page("Link not found", `<div class="sheet"><h1>This link is not valid</h1><p class="t">It may have been mistyped or withdrawn. No action was taken.</p></div>`), undefined, "", 404);
const gone = (title: string, text: string) => response(page(title, `<div class="sheet"><h1>${esc(title)}</h1><p class="t">${esc(text)}</p></div>`), undefined, "", 410);
const ipOf = (r: Request) => (r.headers.get("x-forwarded-for")?.split(",")[0] || r.headers.get("x-real-ip") || "").trim().slice(0, 64);
const enabled = () => !!process.env.STUDIO_PASSWORD;

function proposalPage(token: string, message = "", status = 200) {
  const p = proposalByToken(token);
  if (!p || p.status === "draft") return notFound();
  if (p.status === "revoked") return gone("Proposal withdrawn", "This proposal is no longer available. Please get in touch for an updated one.");
  const who = p.seller.name || "the studio";
  if (p.status === "expired") return gone("Proposal expired", `This proposal has expired. Please contact ${who} for a new one.`);
  const doc = proposalDoc(p);
  const open = p.status === "sent" || p.status === "viewed";
  const issued = p.status === "accepted" ? listInvoices({ proposalId: p.id }).filter((i) => i.status !== "draft") : [];
  const forms = open
    ? `<form class="noprint" method="post" action="/q/${token}" aria-label="Accept this proposal">
<h2>Accept</h2><p class="notice">${esc(CONTRACT_NOTICE)}</p>
<input type="hidden" name="intent" value="accept">
<label>Your full name<input type="text" name="name" required minlength="2" maxlength="100" autocomplete="name"></label>
<label class="c"><input type="checkbox" name="agree" value="yes" required><span>I have read this proposal and accept it on behalf of ${esc(p.client.name)}.</span></label>
<div class="actions"><button type="submit">Accept proposal</button><a class="btn alt" href="/q/${token}/pdf">Download PDF</a></div></form>
<form class="noprint" method="post" action="/q/${token}" aria-label="Decline this proposal"><input type="hidden" name="intent" value="decline">
<label>Not for you? Tell us why (optional)<textarea name="reason" maxlength="500" rows="3"></textarea></label>
<div class="actions"><button class="alt" type="submit">Decline</button></div></form>`
    : `<div class="actions noprint"><a class="btn alt" href="/q/${token}/pdf">Download PDF</a></div>`;
  const invoices = issued.length
    ? `<h2>Your invoices</h2><ul>${issued.map((i) => `<li><a href="/i/${i.token}">${esc(i.number ?? "")} · ${esc(i.label)}</a></li>`).join("")}</ul>`
    : "";
  return response(page(doc.title, `${message ? `<p class="banner" role="status">${esc(message)}</p>` : ""}<div class="sheet">${docBody(doc)}${invoices}${forms}</div>`), undefined, "", status);
}

export function proposalGet(token: string, part: string[]) {
  if (!enabled() || part.length > 1 || (part[0] && part[0] !== "pdf") || !validToken(token)) return notFound();
  const p = proposalByToken(token);
  if (!p || p.status === "draft" || p.status === "revoked") return notFound();
  if (part[0] === "pdf") {
    if (p.status === "expired") return notFound();
    return response(new Uint8Array(renderPdf(proposalDoc(p))), "application/pdf");
  }
  if (p.status === "sent") markViewed(p.id);
  return proposalPage(token);
}
export async function proposalPost(req: Request, token: string, part: string[]) {
  if (!enabled() || part.length || !validToken(token)) return notFound();
  try {
    localPost(req);
    const f = await (await limited(req, 20_000)).formData();
    const p = proposalByToken(token);
    if (!p || p.status === "draft") return notFound();
    const intent = f.get("intent");
    if (intent === "accept") {
      acceptProposal(p.id, { name: String(f.get("name") ?? ""), agreed: f.get("agree") === "yes", ip: ipOf(req), via: "client_link" });
      return proposalPage(token, "Thank you. Your acceptance is recorded and your invoices will follow.");
    }
    if (intent === "decline") {
      declineProposal(p.id, String(f.get("reason") ?? ""));
      return gone("Proposal declined", "Thank you for letting us know. Nothing further will happen on this proposal.");
    }
    return notFound();
  } catch (e) {
    const known = e instanceof Error && /accept|name|cannot become|expired|Tick/i.test(e.message);
    return proposalPage(token, known ? (e as Error).message : "Could not save that. Check the form and try again.", 400);
  }
}

export function invoiceGet(token: string, part: string[]) {
  if (!enabled() || part.length > 1 || (part[0] && part[0] !== "pdf") || !validToken(token)) return notFound();
  const i = invoiceByToken(token);
  if (!i) return notFound();
  if (linkExpired(i)) return gone("Link expired", `This invoice link has expired. Please contact ${i.seller.name || "the studio"} for a new one.`);
  const doc = invoiceDoc(i);
  if (part[0] === "pdf") return response(new Uint8Array(renderPdf(doc)), "application/pdf");
  return response(page(`${doc.kind} ${doc.number ?? ""}`, `<div class="sheet">${docBody(doc)}<div class="actions noprint"><a class="btn alt" href="/i/${token}/pdf">Download PDF</a></div></div>`));
}
