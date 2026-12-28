import { CONTRACT_NOTICE } from "./notice";
import { allocate, formatMoney, percentText } from "./money";
import type { Proposal } from "./proposals";
import type { Invoice } from "./invoices";
import { listCredits, listPayments } from "./invoices";

/** A neutral document model rendered both as HTML (public page, preview) and as a PDF. */
export type Doc = {
  kind: "Proposal" | "Invoice";
  number?: string;
  title: string;
  banner?: string;
  meta: [string, string][];
  parties: { label: string; lines: string[] }[];
  sections: Section[];
};
export type Section = {
  heading?: string;
  text?: string;
  table?: { head: string[]; rows: string[][]; align: ("l" | "r")[] };
  totals?: [string, string, boolean?][];
};
const party = (p: { name: string; address?: string; email?: string; taxId?: string; contact?: string }) =>
  [p.name, p.contact, p.address, p.email, p.taxId ? `Tax ID ${p.taxId}` : ""].filter((x): x is string => !!x && x.trim() !== "");
const shortDate = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

export { CONTRACT_NOTICE };

function taxRows(c: string, label: string, bps: number, tax: number, inclusive: boolean): [string, string][] {
  if (!bps && !tax) return [];
  const name = `${label || "Tax"} ${percentText(bps)}`;
  return [[inclusive ? `Includes ${name}` : name, formatMoney(tax, c)]];
}

export function proposalDoc(p: Proposal): Doc {
  const c = p.currency;
  const once = p.lines.filter((l) => !l.interval);
  const monthly = p.lines.filter((l) => l.interval === "month");
  const table = (ls: typeof once) => ({
    head: ["Item", "Qty", "Price", "Amount"],
    rows: ls.map((l) => [l.description, String(l.qty), formatMoney(l.unit_minor, c), formatMoney(l.unit_minor * l.qty, c)]),
    align: ["l", "r", "r", "r"] as ("l" | "r")[],
  });
  const sections: Section[] = [];
  if (p.scope) sections.push({ heading: "Scope", text: p.scope });
  if (p.timeline) sections.push({ heading: "Timeline", text: p.timeline });
  if (once.length) {
    const totals: [string, string, boolean?][] = [["Subtotal", formatMoney(p.subtotal_minor, c)]];
    if (p.discount_minor) totals.push(["Discount", "-" + formatMoney(p.discount_minor, c)]);
    totals.push(...taxRows(c, p.tax_label, p.tax_bps, p.tax_minor, p.tax_inclusive));
    totals.push(["Project total", formatMoney(p.total_minor, c), true]);
    sections.push({ heading: "Investment", table: table(once), totals });
    const net = p.total_minor - p.tax_minor;
    const w = p.milestones.map((m) => m.bps);
    const nets = allocate(net, w);
    const taxes = allocate(p.tax_minor, w);
    sections.push({
      heading: "Payment schedule",
      table: {
        head: ["Payment", "Share", "Amount"],
        rows: p.milestones.map((m, k) => [m.label, percentText(m.bps), formatMoney(nets[k] + taxes[k], c)]),
        align: ["l", "r", "r"],
      },
    });
  }
  if (monthly.length) {
    sections.push({
      heading: "Monthly services",
      table: table(monthly),
      totals: [["Per month" + (p.tax_bps ? ` (incl. ${p.tax_label || "tax"} ${percentText(p.tax_bps)})` : ""), formatMoney(p.monthly_minor, c), true]],
    });
  }
  if (p.terms) sections.push({ heading: "Terms", text: p.terms });
  if (p.contract_text) sections.push({ heading: "Agreement", text: p.contract_text });
  const banner =
    p.status === "accepted"
      ? `Accepted by ${p.accepted_name} on ${shortDate(p.accepted_at)}`
      : p.status === "declined"
        ? "Declined"
        : p.status === "expired"
          ? "Expired"
          : p.status === "revoked"
            ? "Withdrawn"
            : undefined;
  return {
    kind: "Proposal",
    title: p.title || "Proposal",
    banner,
    meta: [
      ["Date", shortDate(p.sent_at ?? p.created_at)],
      ...(p.valid_until ? ([["Valid until", shortDate(p.valid_until)]] as [string, string][]) : []),
      ["Currency", c],
    ],
    parties: [
      { label: "Prepared for", lines: party({ ...p.client, email: "" }) },
      { label: "Prepared by", lines: party(p.seller) },
    ],
    sections,
  };
}

export function invoiceDoc(i: Invoice): Doc {
  const c = i.currency;
  const sections: Section[] = [];
  const totals: [string, string, boolean?][] = [["Subtotal", formatMoney(i.subtotal_minor, c)]];
  if (i.discount_minor) totals.push(["Discount", "-" + formatMoney(i.discount_minor, c)]);
  totals.push(...taxRows(c, i.tax_label, i.tax_bps, i.tax_minor, i.tax_inclusive));
  totals.push(["Total", formatMoney(i.total_minor, c), true]);
  if (i.status !== "draft") {
    if (i.paid_minor) totals.push(["Paid", "-" + formatMoney(i.paid_minor, c)]);
    if (i.credited_minor) totals.push(["Credited", "-" + formatMoney(i.credited_minor, c)]);
    totals.push(["Balance due", formatMoney(i.balance_minor, c), true]);
  }
  sections.push({
    table: {
      head: ["Description", "Qty", "Price", "Amount"],
      rows: i.lines.map((l) => [l.description, String(l.qty), formatMoney(l.unit_minor, c), formatMoney(l.unit_minor * l.qty, c)]),
      align: ["l", "r", "r", "r"],
    },
    totals,
  });
  if (i.status !== "draft") {
    const pay = listPayments(i.id);
    if (pay.length)
      sections.push({
        heading: "Payments received",
        table: { head: ["Date", "Method", "Amount"], rows: pay.map((p) => [p.paid_on, p.method, formatMoney(p.amount_minor, c)]), align: ["l", "l", "r"] },
      });
    const cr = listCredits(i.id);
    if (cr.length)
      sections.push({
        heading: "Credit notes",
        table: { head: ["Number", "Reason", "Amount"], rows: cr.map((k) => [k.number, k.reason, formatMoney(k.amount_minor, c)]), align: ["l", "l", "r"] },
      });
  }
  if (i.balance_minor > 0 && i.status !== "void" && i.status !== "draft" && (i.payment_instructions || i.payment_link)) {
    const how = [i.payment_instructions, i.payment_link ? `Payment link: ${i.payment_link}` : ""].filter(Boolean).join("\n\n");
    sections.push({ heading: "How to pay", text: how });
  }
  if (i.notes) sections.push({ heading: "Notes", text: i.notes });
  return {
    kind: "Invoice",
    number: i.number ?? undefined,
    title: i.label || "Invoice",
    banner: i.status === "void" ? `Void${i.void_reason ? ": " + i.void_reason : ""}` : i.status === "paid" ? "Paid" : i.status === "draft" ? "Draft: not yet issued" : i.overdue ? "Overdue" : undefined,
    meta: [
      ...(i.number ? ([["Invoice no.", i.number]] as [string, string][]) : []),
      ...(i.issue_date ? ([["Issued", i.issue_date]] as [string, string][]) : []),
      ...(i.due_date ? ([["Due", i.due_date]] as [string, string][]) : []),
      ["Currency", c],
    ],
    parties: [
      { label: "Billed to", lines: party({ ...i.client, email: "" }) },
      { label: "From", lines: party(i.seller) },
    ],
    sections,
  };
}

// ---------- HTML ----------
export const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
export const docCss = `*{box-sizing:border-box}body{margin:0;background:#f5f6fa;color:#18253b;font:16px/1.55 Arial,sans-serif;overflow-wrap:anywhere}
main{max-width:820px;margin:0 auto;padding:clamp(16px,4vw,40px)}
.sheet{background:#fff;border:1px solid #d7dfeb;border-radius:14px;padding:clamp(18px,4vw,40px)}
h1{font-size:clamp(24px,4vw,34px);letter-spacing:-.03em;margin:0 0 4px}h2{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#51637c;margin:28px 0 8px}
.kind{font:700 12px monospace;letter-spacing:.12em;text-transform:uppercase;color:#2853db}
.meta,.parties{display:flex;flex-wrap:wrap;gap:8px 32px;margin:14px 0}.meta div,.parties div{min-width:150px}
.meta small,.parties small{display:block;color:#51637c;font-size:12px;text-transform:uppercase;letter-spacing:.06em}
.banner{margin:14px 0;padding:10px 14px;border-radius:10px;background:#eef2ff;border:1px solid #c8d4ff;font-weight:600}
table{width:100%;border-collapse:collapse;font-size:15px}th,td{padding:9px 6px;border-bottom:1px solid #e6ebf3;text-align:left;vertical-align:top}
th{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#51637c}.r{text-align:right;font-variant-numeric:tabular-nums}
.tot{margin:10px 0 0 auto;max-width:340px}.tot div{display:flex;justify-content:space-between;gap:16px;padding:4px 0}.tot .b{font-weight:700;border-top:1px solid #18253b;margin-top:4px;padding-top:8px}
p.t{white-space:pre-line;margin:0}.notice{font-size:13px;color:#51637c}
form{margin:18px 0 0;display:grid;gap:12px}label{display:grid;gap:4px;font-weight:600;font-size:14px}
input[type=text],textarea{font:inherit;padding:10px 12px;border:1px solid #b9c5d8;border-radius:9px;width:100%}
label.c{display:flex;gap:10px;align-items:flex-start;font-weight:500}label.c input{margin-top:4px}
button,a.btn{font:600 15px Arial;padding:11px 18px;border-radius:9px;border:1px solid #2853db;background:#2853db;color:#fff;cursor:pointer;text-decoration:none;display:inline-block}
button.alt,a.alt{background:#fff;color:#2853db}
button:focus-visible,a:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid #8ca6ff;outline-offset:2px}
.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}
@media print{body{background:#fff}main{padding:0;max-width:none}.sheet{border:0;padding:0}.noprint{display:none!important}}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}`;

export function docBody(d: Doc) {
  const tbl = (t: NonNullable<Section["table"]>) =>
    `<table><thead><tr>${t.head.map((h, k) => `<th scope="col"${t.align[k] === "r" ? ' class="r"' : ""}>${esc(h)}</th>`).join("")}</tr></thead><tbody>${t.rows
      .map((r) => `<tr>${r.map((c, k) => `<td${t.align[k] === "r" ? ' class="r"' : ""}>${esc(c)}</td>`).join("")}</tr>`)
      .join("")}</tbody></table>`;
  return `<span class="kind">${esc(d.kind)}${d.number ? " " + esc(d.number) : ""}</span><h1>${esc(d.title)}</h1>
${d.banner ? `<div class="banner" role="status">${esc(d.banner)}</div>` : ""}
<div class="parties">${d.parties.map((p) => `<div><small>${esc(p.label)}</small>${p.lines.map((l, k) => (k ? esc(l) : `<strong>${esc(l)}</strong>`)).join("<br>")}</div>`).join("")}</div>
<div class="meta">${d.meta.map(([k, v]) => `<div><small>${esc(k)}</small>${esc(v)}</div>`).join("")}</div>
${d.sections
  .map(
    (s) =>
      `${s.heading ? `<h2>${esc(s.heading)}</h2>` : ""}${s.text ? `<p class="t">${esc(s.text)}</p>` : ""}${s.table ? tbl(s.table) : ""}${
        s.totals ? `<div class="tot">${s.totals.map(([k, v, b]) => `<div${b ? ' class="b"' : ""}><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join("")}</div>` : ""
      }`,
  )
  .join("\n")}`;
}
export const page = (title: string, inner: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title><style>${docCss}</style></head><body><main>${inner}</main></body></html>`;

// ---------- PDF ----------
/** Approximate Helvetica advance widths (per 1000 em) for wrapping and right alignment. Deterministic. */
function width(s: string, size: number, bold: boolean) {
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    let f = 556;
    if (ch === " ") f = 278;
    else if ("ijl.,:;'|!".includes(ch)) f = 250;
    else if ("ftrI()[]-/".includes(ch)) f = 333;
    else if ("mwMW".includes(ch)) f = 800;
    else if (c >= 65 && c <= 90) f = 667;
    else if (c > 255) f = 600;
    w += f * (bold ? 1.06 : 1);
  }
  return (w * size) / 1000;
}
function wrap(text: string, max: number, size: number, bold = false) {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? line + " " + word : word;
      if (line && width(next, size, bold) > max) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}
const WIN: Record<string, number> = { "€": 0x80, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97 };
function encode(s: string) {
  const t = s.replaceAll("₹", "INR ").replaceAll("\t", " ");
  let o = "";
  for (const ch of t) {
    const c = ch.codePointAt(0)!;
    const b = WIN[ch] ?? (c >= 32 && c <= 255 ? c : 63);
    o += String.fromCharCode(b);
  }
  return o.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
}

/** Minimal PDF 1.4 (A4, Helvetica, uncompressed text), so snapshot tests can read it and nothing external is needed. */
export function renderPdf(d: Doc): Buffer {
  const W = 595,
    H = 842,
    M = 50,
    R = W - M;
  const pages: string[][] = [[]];
  let y = H - M;
  const cur = () => pages[pages.length - 1];
  const need = (h: number) => {
    if (y - h < M) {
      pages.push([]);
      y = H - M;
    }
  };
  const text = (s: string, x: number, size: number, bold = false, align: "l" | "r" = "l") => {
    const xx = align === "r" ? x - width(s, size, bold) : x;
    cur().push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${xx.toFixed(2)} ${y.toFixed(2)} Td (${encode(s)}) Tj ET`);
  };
  const rule = (gray = 0.8) => cur().push(`${gray} G 0.5 w ${M} ${y.toFixed(2)} m ${R} ${y.toFixed(2)} l S`);
  const para = (s: string, size = 10, bold = false, x = M, max = R - x) => {
    for (const l of wrap(s, max, size, bold)) {
      need(size * 1.4);
      y -= size * 1.4;
      text(l, x, size, bold);
    }
  };
  y -= 12;
  text(`${d.kind.toUpperCase()}${d.number ? " " + d.number : ""}`, M, 9, true);
  y -= 8;
  para(d.title, 20, true);
  if (d.banner) {
    y -= 4;
    para(d.banner, 11, true);
  }
  y -= 10;
  const colW = (R - M) / Math.max(1, d.parties.length);
  const top = y;
  let low = y;
  d.parties.forEach((p, k) => {
    y = top;
    const x = M + k * colW;
    need(14);
    y -= 12;
    text(p.label.toUpperCase(), x, 8, true);
    p.lines.forEach((l, j) => {
      for (const w of wrap(l, colW - 12, 10, j === 0)) {
        y -= 13;
        text(w, x, 10, j === 0);
      }
    });
    low = Math.min(low, y);
  });
  y = low - 8;
  for (const [k, v] of d.meta) {
    need(14);
    y -= 13;
    text(k, M, 9, true);
    text(v, M + 90, 10);
  }
  for (const s of d.sections) {
    y -= 10;
    if (s.heading) {
      need(40);
      y -= 14;
      text(s.heading.toUpperCase(), M, 9, true);
      y -= 2;
    }
    if (s.text) para(s.text, 10);
    if (s.table) {
      const t = s.table;
      const n = t.head.length;
      const numW = 80;
      const fixed = t.align.filter((a) => a === "r").length * numW;
      const flex = (R - M - fixed) / Math.max(1, t.align.filter((a) => a === "l").length);
      const cw = t.align.map((a) => (a === "r" ? numW : flex));
      const xs = cw.map((_, k) => M + cw.slice(0, k).reduce((a, b) => a + b, 0));
      need(30);
      y -= 14;
      t.head.forEach((h, k) => text(h.toUpperCase(), t.align[k] === "r" ? xs[k] + cw[k] - 4 : xs[k], 8, true, t.align[k]));
      y -= 4;
      rule(0.5);
      for (const row of t.rows) {
        const cells = row.map((c, k) => wrap(c, cw[k] - 8, 10));
        const h = Math.max(...cells.map((c) => c.length)) * 13;
        need(h + 6);
        y -= 4;
        const base = y;
        for (let k = 0; k < n; k++) {
          y = base;
          for (const l of cells[k]) {
            y -= 13;
            text(l, t.align[k] === "r" ? xs[k] + cw[k] - 4 : xs[k], 10, false, t.align[k]);
          }
        }
        y = base - h;
        y -= 2;
        rule(0.9);
      }
    }
    if (s.totals)
      for (const [k, v, b] of s.totals) {
        need(18);
        y -= 15;
        text(k, R - 230, 10, !!b);
        text(v, R, 10, !!b, "r");
      }
  }
  // assemble objects: 1 catalog, 2 pages, 3 F1, 4 F2, then per page: page object + content stream
  const objs: string[] = [];
  const kids: number[] = [];
  pages.forEach((_, k) => kids.push(5 + k * 2));
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[2] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  pages.forEach((ops, k) => {
    const content = ops.join("\n");
    objs[5 + k * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + k * 2} 0 R >>`;
    objs[6 + k * 2] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  });
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let k = 1; k < objs.length; k++) {
    offsets[k] = pdf.length;
    pdf += `${k} 0 obj\n${objs[k]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((o) => String(o).padStart(10, "0") + " 00000 n \n")
    .join("")}trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}
