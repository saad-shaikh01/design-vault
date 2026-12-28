import { esc } from "../billing/documents";
import { formatMoney } from "../billing/money";
import { linkExpired } from "../billing/invoices";
import { getBillingSettings } from "../billing/settings";
import { ALLOWED_EXTENSIONS } from "./files";
import { approvals, briefFields, checklist, messages, milestones, progress, revisions, revisionUsage, type Project } from "./projects";
import { files } from "./uploads";
import { deliveryGate, projectInvoices, testimonial, referrals } from "./delivery";
import { getPortalSettings } from "./settings";
import type { PortalLink } from "./links";

const css = `*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:#f6f7f9;color:#1b2330;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;overflow-wrap:anywhere}
a{color:#1d4ed8}a:hover{color:#1e3a8a}
:focus-visible{outline:3px solid #1d4ed8;outline-offset:2px;border-radius:4px}
.skip{position:absolute;left:-999px;top:8px;background:#fff;padding:8px 12px;border-radius:8px;z-index:5}.skip:focus{left:8px}
header.top{background:#fff;border-bottom:1px solid #e2e5ea}
.wrap{max-width:1180px;margin:0 auto;padding:0 clamp(16px,4vw,40px)}
header.top .wrap{display:flex;flex-wrap:wrap;gap:6px 24px;align-items:baseline;justify-content:space-between;padding-top:18px;padding-bottom:18px}
.brand{font-weight:650;letter-spacing:-.01em}.tag{color:#5b6677;font-size:14px}
h1{font-size:clamp(26px,4.2vw,40px);line-height:1.12;letter-spacing:-.025em;margin:28px 0 6px}
.lede{color:#5b6677;margin:0 0 20px;max-width:60ch}
.grid{display:grid;gap:20px;align-items:start;padding-bottom:56px}
@media(max-width:979px){.aside{order:-1}}
@media(min-width:980px){.grid{grid-template-columns:minmax(0,1fr) 340px}.aside{position:sticky;top:16px}}
.stack{display:grid;gap:20px;min-width:0}
section.card{background:#fff;border:1px solid #e2e5ea;border-radius:14px;padding:clamp(16px,2.6vw,26px)}
h2{font-size:18px;letter-spacing:-.01em;margin:0 0 4px}h3{font-size:15px;margin:0}
.sub{color:#5b6677;font-size:14px;margin:0 0 14px}
.bar{height:10px;border-radius:99px;background:#e8ebf0;overflow:hidden;margin:10px 0 6px}.bar i{display:block;height:100%;background:#1d4ed8;border-radius:99px}
.chip{display:inline-block;font-size:12px;font-weight:650;padding:3px 10px;border-radius:99px;background:#eef1f6;color:#3a4658}
.chip.ok{background:#e4f5ea;color:#17673a}.chip.warn{background:#fdf0d8;color:#7a4b00}
ul.plain{list-style:none;margin:0;padding:0;display:grid;gap:0}
ul.plain>li{padding:12px 0;border-top:1px solid #edf0f4;display:grid;gap:8px}ul.plain>li:first-child{border-top:0;padding-top:0}
.row{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;justify-content:space-between}
.hint{color:#5b6677;font-size:14px;margin:0}
form{display:grid;gap:10px;margin:0}label{display:grid;gap:4px;font-size:14px;font-weight:600}label span.o{font-weight:400;color:#5b6677}
input,textarea{font:inherit;color:inherit;background:#fff;border:1px solid #b9c1ce;border-radius:10px;padding:10px 12px;min-height:44px;width:100%}
textarea{min-height:88px;resize:vertical}input[type=file]{padding:8px}input[type=checkbox]{width:20px;min-height:20px;height:20px;padding:0;accent-color:#1d4ed8}
label.c{display:flex;gap:10px;align-items:flex-start;font-weight:400}
button,.btn{font:inherit;font-weight:650;cursor:pointer;border:1px solid #1d4ed8;background:#1d4ed8;color:#fff;border-radius:10px;padding:10px 16px;min-height:44px;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}
button:hover,.btn:hover{background:#1e3a8a;border-color:#1e3a8a;color:#fff}
button.alt,.btn.alt{background:#fff;color:#1d4ed8}button.alt:hover,.btn.alt:hover{background:#eef2ff;color:#1e3a8a}
.actions{display:flex;flex-wrap:wrap;gap:10px}
.note{padding:12px 14px;border-radius:10px;background:#eef2ff;border:1px solid #c9d6ff;font-size:15px}
.note.err{background:#fdecea;border-color:#f3b8b2;color:#7a1710}
details{border:1px solid #e2e5ea;border-radius:10px;padding:10px 14px}summary{cursor:pointer;font-weight:650;min-height:32px;display:flex;align-items:center}details[open] summary{margin-bottom:10px}
.steps{list-style:none;margin:0;padding:0;display:grid;gap:10px}.steps li{display:flex;gap:10px;align-items:flex-start}
.dot{flex:none;width:20px;height:20px;border-radius:50%;border:2px solid #b9c1ce;margin-top:2px}.dot.done{background:#17803d;border-color:#17803d;position:relative}.dot.done::after{content:"";position:absolute;left:5px;top:1px;width:5px;height:10px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg)}
.msg{padding:10px 14px;border-radius:12px;max-width:92%;background:#f1f3f7}.msg.me{background:#e6eeff;margin-left:auto}.msg small{display:block;color:#5b6677;font-size:12px}
.msgs{display:grid;gap:10px;max-height:420px;overflow:auto;margin-bottom:14px}
.money{font-variant-numeric:tabular-nums;white-space:nowrap}
footer{color:#5b6677;font-size:13px;padding:0 0 40px}
@media(prefers-reduced-motion:no-preference){.bar i{transition:width .4s ease}button,.btn{transition:background-color .15s ease}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}`;

const chip = (text: string, tone = "") => `<span class="chip ${tone}">${esc(text)}</span>`;
const date = (iso: string | null) => (iso ? iso.slice(0, 10) : "");
const fileSize = (n: number) => (n >= 1_048_576 ? (n / 1_048_576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
const STATUS: Record<string, string> = { brief: "Collecting your brief", active: "In progress", review: "In review", delivered: "Delivered", closed: "Closed" };

export function pageShell(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="same-origin"><title>${esc(title)}</title><style>${css}</style></head><body>${body}</body></html>`;
}
export function messagePage(title: string, text: string) {
  const who = getBillingSettings().businessName;
  return pageShell(title, `<header class="top"><div class="wrap"><span class="brand">${esc(who || "Client portal")}</span></div></header><main class="wrap" id="main"><h1>${esc(title)}</h1><p class="lede">${esc(text)}</p></main>`);
}

type Flash = { ok?: string; error?: string };
export function renderPortal(token: string, project: Project, link: PortalLink, flash: Flash = {}, now = new Date()) {
  const p = project;
  const biz = getBillingSettings();
  const settings = getPortalSettings();
  const base = `/portal/${token}`;
  const ms = milestones(p.id);
  const pct = progress(p.id);
  const cl = checklist(p.id, "asset");
  const mine = files(p.id, "client");
  const final = files(p.id, "studio");
  const delivered = p.status === "delivered";
  const usage = revisionUsage(p.id);
  const invoices = projectInvoices(p);
  const gate = deliveryGate(p.id);
  const apps = approvals(p.id);
  const revs = revisions(p.id);
  const thread = messages(p.id);
  const t = delivered ? testimonial(p.id) : undefined;
  const accept = ALLOWED_EXTENSIONS.map((e) => "." + e).join(",");
  const upload = (itemId: string, label: string) => `<form method="post" action="${base}" enctype="multipart/form-data" aria-label="Upload for ${esc(label)}"><input type="hidden" name="intent" value="upload"><input type="hidden" name="checklist" value="${itemId}">
<label>Choose a file for “${esc(label)}”<input type="file" name="file" required accept="${accept}"></label><div class="actions"><button type="submit" class="alt">Upload</button></div></form>`;

  const needs = cl
    .map((i) => {
      const its = mine.filter((f) => f.checklist_id === i.id);
      const state = i.status === "provided" ? chip("Received", "ok") : i.status === "na" ? chip("Not needed") : chip("Needed", "warn");
      const list = its.length ? `<ul class="plain">${its.map((f) => `<li><div class="row"><a href="${base}/file/${f.id}">${esc(f.name)}</a><span class="hint">${fileSize(f.size)} · ${date(f.created_at)}</span></div></li>`).join("")}</ul>` : "";
      const provide =
        i.status === "pending"
          ? `<form method="post" action="${base}" aria-label="Mark ${esc(i.label)} as provided"><input type="hidden" name="intent" value="provided"><input type="hidden" name="checklist" value="${i.id}"><div class="actions"><button type="submit" class="alt">Mark as provided</button></div></form>`
          : "";
      return `<li><div class="row"><h3>${esc(i.label)}</h3>${state}</div><p class="hint">${esc(i.hint)}</p>${list}${i.status === "na" ? "" : upload(i.id, i.label)}${provide}</li>`;
    })
    .join("");
  const other = mine.filter((f) => !f.checklist_id);

  const briefHtml = `<details${Object.values(p.brief).some(Boolean) ? "" : " open"}><summary>Project brief</summary><form method="post" action="${base}" aria-label="Project brief"><input type="hidden" name="intent" value="brief">
${briefFields.map((f) => `<label>${esc(f.label)} <span class="o">${esc(f.hint)}</span>${f.key === "deadline" ? `<input name="${f.key}" maxlength="120" value="${esc(p.brief[f.key])}">` : `<textarea name="${f.key}" maxlength="1500">${esc(p.brief[f.key])}</textarea>`}</label>`).join("")}
<div class="actions"><button type="submit">Save brief</button></div></form></details>`;

  const approvalsHtml = apps.length
    ? `<section class="card" id="approvals" aria-labelledby="h-app"><h2 id="h-app">Approvals</h2><p class="sub">Tell us when something is good to go.</p><ul class="plain">${apps
        .map((a) =>
          a.status === "pending"
            ? `<li><div class="row"><h3>${esc(a.title)}</h3>${chip("Waiting for you", "warn")}</div>${a.detail ? `<p class="hint">${esc(a.detail)}</p>` : ""}
<form method="post" action="${base}" aria-label="Answer: ${esc(a.title)}"><input type="hidden" name="approval" value="${a.id}"><label>Your name<input name="name" required minlength="2" maxlength="100" autocomplete="name"></label>
<label>Comment <span class="o">required if you want changes</span><textarea name="comment" maxlength="1000"></textarea></label>
<div class="actions"><button type="submit" name="intent" value="approve">Approve</button><button type="submit" class="alt" name="intent" value="changes">Ask for changes</button></div></form></li>`
            : `<li><div class="row"><h3>${esc(a.title)}</h3>${a.status === "approved" ? chip("Approved", "ok") : chip("Changes requested")}</div><p class="hint">${esc(a.decided_name)} · ${date(a.decided_at)}${a.comment ? ` · ${esc(a.comment)}` : ""}</p></li>`,
        )
        .join("")}</ul></section>`
    : "";

  const revisionsHtml = `<section class="card" id="revisions" aria-labelledby="h-rev"><h2 id="h-rev">Revisions</h2>
<p class="sub">Your package includes ${usage.cap} revision round${usage.cap === 1 ? "" : "s"}. <strong>${usage.used} used, ${usage.left} left.</strong></p>
${revs.length ? `<ul class="plain">${revs.map((r) => `<li><div class="row"><h3>#${r.seq} ${esc(r.title)}</h3>${chip(r.status === "requested" ? "Requested" : r.status === "in_progress" ? "In progress" : r.status === "done" ? "Done" : "Declined", r.status === "done" ? "ok" : "")}</div>${r.detail ? `<p class="hint">${esc(r.detail)}</p>` : ""}</li>`).join("")}</ul>` : ""}
${usage.left > 0 && p.status !== "delivered" ? `<form method="post" action="${base}" aria-label="Request a revision"><input type="hidden" name="intent" value="revision"><label>What should change?<input name="title" required maxlength="120"></label><label>Details <span class="o">optional</span><textarea name="detail" maxlength="2000"></textarea></label><div class="actions"><button type="submit">Send revision request</button></div></form>` : usage.left <= 0 ? `<p class="note">All revision rounds are used. Send us a message below to arrange an extra round.</p>` : ""}</section>`;

  const invoicesHtml = invoices.length
    ? `<section class="card" id="invoices" aria-labelledby="h-inv"><h2 id="h-inv">Invoices</h2><ul class="plain">${invoices
        .map((i) => `<li><div class="row"><h3>${esc(i.number ?? "")} · ${esc(i.label)}</h3>${i.balance_minor > 0 ? chip("Balance due", "warn") : chip("Paid", "ok")}</div><div class="row"><span class="money">${formatMoney(i.total_minor, i.currency)}${i.balance_minor > 0 ? ` · due ${formatMoney(i.balance_minor, i.currency)}` : ""}</span>${linkExpired(i, now) ? "" : `<a href="/i/${i.token}">Open invoice</a>`}</div></li>`)
        .join("")}</ul></section>`
    : "";

  const finalHtml = delivered
    ? `<section class="card" id="files" aria-labelledby="h-fin"><h2 id="h-fin">Your final files</h2><p class="sub">Delivered ${date(p.delivered_at)}.</p><ul class="plain">${final.filter((f) => f.released_at).map((f) => `<li><div class="row"><a href="${base}/file/${f.id}">${esc(f.name)}</a><span class="hint">${fileSize(f.size)}</span></div></li>`).join("")}</ul></section>`
    : `<section class="card" id="files" aria-labelledby="h-fin"><h2 id="h-fin">Final files</h2><p class="hint">Your final files will appear here after delivery.${gate.invoices.some((i) => i.counts && i.balance_minor > 0) ? " Delivery follows payment of the project invoices." : ""}</p></section>`;

  const msgs = `<section class="card" id="messages" aria-labelledby="h-msg"><h2 id="h-msg">Messages</h2><p class="sub">Questions or updates for ${esc(biz.businessName || "us")}. We read this thread; nothing here is emailed automatically.</p>
${thread.length ? `<div class="msgs" role="log" aria-label="Message history">${thread.map((m) => `<div class="msg ${m.sender === "client" ? "me" : ""}"><small>${m.sender === "client" ? "You" : esc(biz.businessName || "Studio")} · ${date(m.created_at)}</small>${esc(m.body).replaceAll("\n", "<br>")}</div>`).join("")}</div>` : ""}
<form method="post" action="${base}" aria-label="Send a message"><input type="hidden" name="intent" value="message"><label>Your message<textarea name="body" required maxlength="2000"></textarea></label><div class="actions"><button type="submit">Send message</button></div></form></section>`;

  const after =
    delivered && t
      ? `<section class="card" id="thanks" aria-labelledby="h-th"><h2 id="h-th">How did we do?</h2>
${t.status === "received" ? `<p class="sub">Thank you for your words.</p>` : `<p class="sub">A sentence or two helps other businesses decide.</p>
<form method="post" action="${base}" aria-label="Leave a testimonial"><input type="hidden" name="intent" value="testimonial"><label>Your testimonial<textarea name="text" required minlength="10" maxlength="1500"></textarea></label><label>Your name<input name="author" required minlength="2" maxlength="100" autocomplete="name"></label>
<label class="c"><input type="checkbox" name="publish" value="yes"><span>You may publish this with my name.</span></label><div class="actions"><button type="submit">Send testimonial</button>${t.review_url ? `<a class="btn alt" href="${esc(t.review_url)}" rel="noopener noreferrer" target="_blank">Leave a public review</a>` : ""}</div></form>`}
${t.status === "received" && t.review_url ? `<div class="actions"><a class="btn alt" href="${esc(t.review_url)}" rel="noopener noreferrer" target="_blank">Leave a public review</a></div>` : ""}
<h3 style="margin-top:22px">Know someone who needs a website?</h3>
<form method="post" action="${base}" aria-label="Refer someone"><input type="hidden" name="intent" value="referral"><label>Their name<input name="name" required minlength="2" maxlength="100"></label><label>Business <span class="o">optional</span><input name="business" maxlength="140"></label><label>Email or phone<input name="contact" required maxlength="160"></label><label>Note <span class="o">optional</span><textarea name="note" maxlength="500"></textarea></label><div class="actions"><button type="submit" class="alt">Send introduction</button></div></form>
${referrals(p.id).length ? `<p class="hint">You have introduced ${referrals(p.id).length} ${referrals(p.id).length === 1 ? "person" : "people"}. Thank you.</p>` : ""}</section>`
      : "";

  const banner = flash.error ? `<p class="note err" role="alert">${esc(flash.error)}</p>` : flash.ok ? `<p class="note" role="status">${esc(flash.ok)}</p>` : "";
  const body = `<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap"><span class="brand">${esc(biz.businessName || "Client portal")}</span><span class="tag">Private project page</span></div></header>
<main class="wrap" id="main"><h1>${esc(p.name)}</h1><p class="lede">Everything for your project in one place: what we need from you, where we are, and your files.</p>${banner}
<div class="grid"><div class="stack">
<section class="card" id="needs" aria-labelledby="h-need"><h2 id="h-need">What we need from you</h2><p class="sub">Upload files up to ${settings.maxUploadMb} MB. Never send passwords here: we arrange domain access safely with you directly.</p>${briefHtml}<ul class="plain" style="margin-top:16px">${needs}</ul>
${other.length ? `<h3 style="margin-top:16px">Other files you sent</h3><ul class="plain">${other.map((f) => `<li><div class="row"><a href="${base}/file/${f.id}">${esc(f.name)}</a><span class="hint">${fileSize(f.size)}</span></div></li>`).join("")}</ul>` : ""}
<form method="post" action="${base}" enctype="multipart/form-data" aria-label="Upload another file" style="margin-top:16px"><input type="hidden" name="intent" value="upload"><label>Another file<input type="file" name="file" required accept="${accept}"></label><div class="actions"><button type="submit" class="alt">Upload</button></div></form>
<p class="hint" style="margin-top:8px">Accepted: ${ALLOWED_EXTENSIONS.join(", ")}.</p></section>
${approvalsHtml}${revisionsHtml}${finalHtml}${msgs}${after}</div>
<aside class="stack aside" aria-label="Project summary"><section class="card" aria-labelledby="h-prog"><h2 id="h-prog">Progress</h2><div class="row">${chip(STATUS[p.status] ?? p.status, delivered ? "ok" : "")}<span class="hint">${pct}%</span></div>
<div class="bar" role="progressbar" aria-label="Project progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>
<ol class="steps" style="margin-top:14px">${ms.map((m) => `<li><span class="dot ${m.done_at ? "done" : ""}" aria-hidden="true"></span><span>${esc(m.title)}${m.done_at ? ` <span class="hint">(done ${date(m.done_at)})</span>` : m.due_date ? ` <span class="hint">(due ${esc(m.due_date)})</span>` : ""}</span></li>`).join("")}</ol>
${p.preview_url ? `<div class="actions" style="margin-top:16px"><a class="btn" href="${esc(p.preview_url)}" target="_blank" rel="noopener noreferrer">Open your preview</a></div>` : ""}</section>${invoicesHtml}</aside></div>
<footer>This private link was made for you and expires on ${date(link.expires_at)}. Please do not share it.</footer></main>`;
  return pageShell(`${p.name} · project portal`, body);
}
