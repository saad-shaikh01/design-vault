import type { Demo, Profile } from "./model";
export const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
export const pages = ["home", "services", "about", "contact"];
export const sheet = `*{box-sizing:border-box}body{margin:0;color:#132925;background:#f7f7f1;font:16px/1.55 Arial,sans-serif;overflow-wrap:anywhere}main{width:min(90%,1160px);margin:auto}nav,footer,.row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:16px}nav,footer{padding:26px 0;border-bottom:1px solid #18261928}footer{border-top:1px solid #18261928;margin-top:60px}a{color:inherit;text-underline-offset:4px}nav a{text-decoration:none}nav strong{font-size:21px;letter-spacing:-.7px}small{font:bold 12px monospace;letter-spacing:1.4px;text-transform:uppercase}h1,h2,h3{line-height:1.04;letter-spacing:-.05em;text-wrap:balance;margin:.45em 0}h1{font-size:clamp(42px,6vw,94px)}h2{font-size:clamp(30px,4vw,58px)}h3{font-size:24px}p{max-width:62ch;white-space:pre-line}.hero,.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4vw;align-items:center;padding:6vw 0}.grid{align-items:stretch;padding:22px 0;gap:16px}.card{background:#fff;color:#142a26;border-radius:14px;padding:clamp(18px,3vw,44px)}.btn,button{font:600 15px Arial;display:inline-block;background:#183831;color:white;padding:15px 21px;border:0;border-radius:30px;cursor:pointer;text-decoration:none;margin:10px 0}.art{width:100%;aspect-ratio:1/1.08;object-fit:cover;display:block;border-radius:18px}.editorial h1,.editorial h2{font-family:Georgia,serif;font-weight:400}.editorial .art{border-radius:50% 50% 0 0}.bold{background:#102721;color:#f9fff9}.bold h1{text-transform:uppercase;font-weight:900}.bold .btn,.bold button{background:#e4faac;color:#152d22;border-radius:3px}.bold .art{border-radius:0}.minimal{background:white}.minimal .card{background:#f0f4f5}.minimal .hero{grid-template-columns:2fr 1fr}.minimal .art{aspect-ratio:1}label{display:block;margin:14px 0}input,textarea,select{font:inherit;background:white;color:#162622;border:1px solid #acb8b4;border-radius:8px;padding:12px;display:block;width:100%;max-width:100%}textarea{min-height:110px}section{margin:32px 0}details{padding:14px 0;border-bottom:1px solid #80908555}summary{cursor:pointer;font-weight:bold}@media(max-width:720px){.hero,.grid,.minimal .hero{grid-template-columns:1fr}.hero{padding:38px 0;gap:30px}.art{aspect-ratio:1.35}nav{font-size:14px;gap:12px}nav .row{gap:12px}footer{margin-top:32px}}`;
export function documentHtml(
  title: string,
  body: string,
  css = "",
  mode = "",
  description = "",
) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title><meta name="description" content="${escape(description)}"><style>${sheet + css}</style></head><body class="${mode}"><main>${body}</main></body></html>`;
}
export function site(
  p: Profile,
  d: Demo,
  page: string,
  href: (k: string) => string,
  art = "",
  portable = false,
) {
  const e = escape,
    name = e(p.name),
    city = e(p.city),
    cta = `<a class="btn" href="${href("contact")}">${e(d.cta)} ↗</a>`;
  const nav = `<nav><a href="${href("home")}"><strong>${name}</strong></a><div class="row">${pages
    .slice(1)
    .map((k) => `<a href="${href(k)}">${k[0].toUpperCase() + k.slice(1)}</a>`)
    .join("")}</div></nav>`;
  const palette = d.accent;
  const visual = art
    ? `<img class="art" src="${art}" alt="${name}">`
    : `<svg class="art" viewBox="0 0 500 540" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="500" height="540" fill="${palette}"/><circle cx="250" cy="240" r="186" fill="#fffcde" opacity=".72"/><path d="M0 493L260 112 500 490V540H0" fill="#102721" opacity=".88"/><path d="M0 264L500 510V540H0" fill="${palette}"/><text x="250" y="350" font-size="112" fill="white" text-anchor="middle" font-family="Georgia">${e(Array.from(p.name)[0])}</text></svg>`;
  const items = p.services
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const services = `<section><small>01 / What we do</small><h2>Services</h2><div class="grid">${(items.length ? items : [p.industry || "General enquiries"]).map((v, i) => `<div class="card"><small>${String(i + 1).padStart(2, "0")}</small><h3>${e(v)}</h3><a href="${href("contact")}">Ask about ${e(v)} →</a></div>`).join("")}</div></section>`;
  const about = `<section><small>02 / About</small><h2>${name}</h2><p>${e(p.about || d.intro)}</p><p>${[city, e(p.hours)].filter(Boolean).join(" · ")}</p>${cta}</section>`;
  const contact = `<div class="grid"><section><small>${city}</small><h1>${e(d.cta)}</h1><p>${e(p.hours)}</p>${p.phone ? `<p><a href="tel:${p.phone.replace(/[^+0-9]/g, "")}">${e(p.phone)}</a></p>` : ""}${p.email ? `<p><a href="mailto:${e(p.email)}">${e(p.email)}</a></p>` : ""}${p.social ? `<a href="${e(p.social)}">Social profile ↗</a>` : ""}</section>${portable ? about : `<section class="card"><small>Interactive concept</small><h3>Plan your enquiry</h3><p>Try the form. Nothing is submitted.</p><label>Service<select>${items.map((v) => "<option>" + e(v) + "</option>").join("")}<option>General</option></select></label><label>Project details<textarea placeholder="What do you need?"></textarea></label><details><summary>Preview next step</summary><p>A live enquiry would go to the business for a reply. No message was sent.</p></details></section>`}</div>`;
  const home = `<div class="hero"><div><small>${e(p.industry)} · ${city}</small><h1>${e(d.headline)}</h1><p>${e(d.intro)}</p>${cta}</div>${visual}</div>${services}${about}`;
  return documentHtml(
    p.name + " — " + page,
    nav +
      ({
        home,
        services: services + cta,
        about: `<div class="hero">${about}${visual}</div>`,
        contact,
      }[page] || home) +
      `<footer>${name}<a href="${href("contact")}">Contact ↗</a>${portable ? "" : "<small>Design concept</small>"}</footer>`,
    `nav{border-top:6px solid ${palette}}`,
    d.style.toLowerCase(),
    d.intro,
  );
}
