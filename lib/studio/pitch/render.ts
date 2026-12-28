import { documentHtml, escape as e } from "../site";

export type PitchExtras = {
  /** Calendar link shown as the primary action. */
  booking?: string;
  video?: { src?: string; url?: string; name?: string };
  demoUrl?: string;
};
export function bookingLabel(url: string) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, "");
    if (/(^|\.)cal\.com$/.test(h)) return "Cal.com";
    if (/(^|\.)calendly\.com$/.test(h)) return "Calendly";
    if (/(^|\.)google\.com$|^calendar\.app\.google$/.test(h)) return "Google Calendar";
    return "";
  } catch {
    return "";
  }
}
export const bookingButton = (url: string, cls = "btn") => {
  const via = bookingLabel(url);
  return `<a class="${cls}" href="${e(url)}" target="_blank" rel="noopener noreferrer">Book a call${via ? " on " + via : ""} ↗</a>`;
};
export function videoBlock(v: NonNullable<PitchExtras["video"]>) {
  if (!v.src && !v.url) return "";
  return `<section data-section="video" id="walkthrough"><h2>Short walkthrough</h2>${
    v.src
      ? `<video controls preload="metadata" playsinline src="${e(v.src)}" aria-label="Walkthrough of the website concept"></video>`
      : `<p><a class="btn" href="${e(v.url!)}" target="_blank" rel="noopener noreferrer">Watch the walkthrough ↗</a></p><small>Opens on another website</small>`
  }</section>`;
}
export const extraCss = `video{display:block;width:100%;max-width:960px;border-radius:12px;background:#000}.primary-cta{font-size:17px;padding:17px 26px}.demo-link{display:inline-block;margin:6px 0}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;animation:none!important;transition:none!important}}`;

/**
 * Page script: sends which sections were seen and visible time on page. Runs only when the owner switched
 * counting on, and never when the browser sends Do Not Track or Global Privacy Control.
 */
export function trackerScript(root: string, nonce: string) {
  return `<script nonce="${nonce}">(()=>{if(navigator.doNotTrack==='1'||navigator.globalPrivacyControl)return;
const send=b=>{try{fetch('${root}/t',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify(b)})}catch(_){}};
const seen=new Set,io='IntersectionObserver'in window?new IntersectionObserver(es=>es.forEach(x=>{const k=x.target.dataset.section;if(x.isIntersecting&&k&&!seen.has(k)){seen.add(k);send({kind:'section',section:k})}}),{threshold:.4}):null;
document.querySelectorAll('[data-section]').forEach(n=>io&&io.observe(n));
let shown=0,since=document.visibilityState==='visible'?Date.now():0,sent=0;
const flush=()=>{if(since){shown+=Date.now()-since;since=0}if(shown-sent>=1000){send({kind:'time',ms:shown-sent});sent=shown}};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flush();else since=Date.now()});
addEventListener('pagehide',flush);setInterval(()=>{if(document.visibilityState==='visible'){flush();since=Date.now()}},15000)})()</script>`;
}

/** Shown instead of the proposal when the link has a password. Reveals nothing about the business. */
export function gatePage(token: string, _nonce: string, message = "") {
  return documentHtml(
    "Private proposal",
    `<nav><strong>Private proposal</strong></nav><section aria-labelledby="gate-h"><h1 id="gate-h" style="font-size:clamp(30px,5vw,56px)">This proposal is protected</h1>
<p>Enter the password you were given to open it.</p>${message ? `<p role="alert">${e(message)}</p>` : ""}
<form action="/p/${token}" method="post"><label>Password<input type="password" name="password" required maxlength="100" autocomplete="current-password" autofocus></label><button name="intent" value="unlock">Open proposal</button></form>
<small>A cookie keeps you signed in on this device for 12 hours. Nothing else is stored.</small></section>`,
  ).replace("<head>", '<head><meta name="robots" content="noindex,nofollow,noarchive">');
}
export const unavailablePage = () =>
  documentHtml(
    "Link unavailable",
    `<nav><strong>Private proposal</strong></nav><section><h1 style="font-size:clamp(30px,5vw,56px)">This link is no longer available</h1><p>It may have expired or been closed. Ask the sender for a new one.</p></section>`,
  ).replace("<head>", '<head><meta name="robots" content="noindex,nofollow,noarchive">');
