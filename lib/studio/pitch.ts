import { documentHtml, escape as e } from "./site";
import type { Snapshot } from "./model";
import { bookingButton, extraCss, trackerScript, videoBlock, type PitchExtras } from "./pitch/render";
const css = `.frame{width:100%;height:680px;position:relative;background:white;margin:16px auto;border:1px solid #dde0d5;overflow:hidden;border-radius:12px}.frame iframe,.frame img{display:block;width:100%;height:100%;border:none;object-fit:cover;object-position:top;position:absolute;inset:0}.frame img{pointer-events:none;clip-path:inset(0 50% 0 0)}.frame .line{position:absolute;height:100%;width:3px;background:#ffb866;left:50%;pointer-events:none}.frame.mobile{max-width:390px}input[type=range]{accent-color:#17574b;padding:0}button.alt{color:#153e36;background:#dfe9e3}h1{font-size:clamp(44px,6vw,82px)}form{margin:18px 0}.money{font-size:34px;font-weight:bold}a.btn{margin-right:8px}@media(max-width:700px){.frame{height:560px}}`;
export function pitch(
  s: Snapshot,
  paid: boolean,
  nonce: string,
  message = "",
  portal = "",
  ext: PitchExtras = {},
) {
  const root = "/p/" + s.token,
    o = s.offer,
    p = s.profile,
    images = s.audit?.images || {};
  const comparison = `<section data-section="compare"><div class="row"><h2>Explore the concept</h2><div><button type="button" id="desktop">Desktop</button> <button type="button" class="alt" id="mobile">Mobile</button></div></div>
 <div id="compare"><div class="row"><small>Before</small><small>New design</small></div><input aria-label="Reveal original website" type="range" value="50" id="slider"></div>
 <div class="frame" id="frame"><iframe src="${root}/home" title="Website concept"></iframe><img id="old" alt="Current website"><div class="line" id="line"></div></div>
 <a href="${root}/home">Open full website ↗</a>
 <script nonce="${nonce}">const find=id=>document.getElementById(id),available=${JSON.stringify(["mobile", "desktop"].filter((k) => images[k]))};
 function change(device){const yes=available.includes(device);find('frame').classList.toggle('mobile',device==='mobile');find('old').style.display=yes?'block':'none';find('line').hidden=find('compare').hidden=!yes;if(yes)find('old').src='${root}/before-'+device}
 find("slider").oninput=event=>{const n=event.target.value;find("old").style.clipPath="inset(0 "+(100-n)+"% 0 0)";find("line").style.left=n+"%"}
 for(const key of ['mobile','desktop'])find(key).onclick=()=>change(key)
 change(available.length===1?available[0]:innerWidth<700?'mobile':'desktop')</script></section>`;
  return documentHtml(
    p.name + " · Website proposal",
    `<nav><strong>${e(p.name)}</strong><small>Private concept · expires ${new Date(s.expires).toISOString().slice(0, 10)}</small></nav>${message ? "<p role='status'>" + e(message) + "</p>" : ""}
 <section data-section="intro"><small>${e(p.city)} / Website proposal</small><h1>A new website for ${e(p.name)}</h1>
 <p>${e(s.demo.intro)}</p>${ext.booking ? bookingButton(ext.booking, "btn primary-cta") : ""}<a href="#proposal">Review proposal ↓</a></section>
 ${s.audit?.findings.length ? `<div class="card" data-section="findings"><h3>What we noticed</h3><p>${e(s.audit.findings.join("\n"))}</p><small>Reviewed ${s.audit.date}</small></div>` : ""}
 ${comparison}
 ${ext.demoUrl ? `<section><h2>Live demo</h2><p>A hosted preview of the concept, private to this proposal.</p><a class="btn" href="${e(ext.demoUrl)}" target="_blank" rel="noopener noreferrer">Open the live demo ↗</a></section>` : ""}
 ${ext.video ? videoBlock(ext.video) : ""}
 <section class="grid" id="proposal" data-section="proposal"><div><small>Project scope</small><h2>Website proposal</h2><p>${e(o.scope)}</p><p>${e(o.timeline)}</p></div><div class="card"><small>Project total · USD</small><div class="money">$${o.price.toLocaleString("en-US")}</div><p>${e(o.invoice)}</p>${paid ? "Payment recorded" : s.accepted && o.payment ? `<a class="btn" href="${e(o.payment)}">View payment page ↗</a>` : ""}${ext.booking && !s.accepted ? bookingButton(ext.booking, "btn") : ""}${portal}</div></section>
 <footer><small>Private review</small>${s.tracking ? "Page opens, the sections viewed and time on page are counted. These counts are not unique people and nothing identifies you. No cookies are used unless this link has a password." : ""}</footer>${s.tracking ? trackerScript(root, nonce) : ""}`,
    css + extraCss,
  );
}
