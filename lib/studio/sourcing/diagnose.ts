import type { Audit, DiagnosisTag, Enrichment } from "../model";
import { attrs, pageLinks, plain, tags, textOf, withoutScripts } from "./extract";

export type Page = { url: string; html: string; ms: number; bytes: number };
export type Diagnosis = Enrichment["diagnosis"];

const builders: [RegExp, string][] = [
  [/static\.parastorage\.com|wixstatic\.com|content=["']Wix\.com/i, "Wix site builder"],
  [/<meta[^>]+generator[^>]+Blogger|blogger\.com\/static|\.blogspot\./i, "Blogger"],
  [/weebly\.com|content=["']Weebly/i, "Weebly site builder"],
  [/content=["'][^"']*(?:Starfield|GoDaddy)|img1\.wsimg\.com\/blobby/i, "GoDaddy Website Builder"],
  [/jimdo(?:free|site)?\.com|content=["']Jimdo/i, "Jimdo site builder"],
  [/yolasite\.com|content=["']Yola/i, "Yola site builder"],
];
const legacy = /<(?:frameset|marquee|blink)\b|<font\b|<center\b|\.swf\b|<embed[^>]+shockwave/i;
const formEmbeds = /typeform\.com|jotform|hubspot|forms\.gle|docs\.google\.com\/forms|formspree|wpcf7|gravity|elementor-form|wufoo|tally\.so|formidable|ninja-forms|contact-form|\bcf7\b/i;
const bookingText = /\b(book(?:ing)?|reserve|reservations?|appointments?|schedule|make a booking)\b/i;
const bookingHost = /calendly|booksy|fresha|opentable|resy\.com|setmore|acuityscheduling|squareup\.com\/appointments|simplybook|mindbody|treatwell|zocdoc|vagaro|youcanbook|appointlet|cal\.com/i;

function builder(html: string, year: number) {
  for (const [re, label] of builders) if (re.test(html)) return label;
  const wp = /<meta[^>]+generator[^>]+content=["']WordPress\s+(\d+)\.(\d+)/i.exec(html);
  if (wp && Number(wp[1]) < 5) return `WordPress ${wp[1]}.${wp[2]} (released before 2018)`;
  if (legacy.test(html)) return "legacy page markup (font, center or Flash tags)";
  const years = [...textOf(html).matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(20\d{2}|19\d{2})/gi)].map((m) => Number(m[1]));
  if (years.length && Math.max(...years) <= year - 4) return `footer still says ${Math.max(...years)}`;
  return "";
}
const tidy = (p: string) => p.replace(/^https?:\/\/[^/]+/, "") || "/";

/**
 * Site diagnosis from the pages that were read. `broken` is the list of checked same-site links that
 * answered 404/410 (the caller owns the HTTP, so this stays pure and fixture-testable).
 */
export function diagnose(input: { pages: Page[]; checked: number; broken: string[]; year: number; audit?: Audit }): Diagnosis {
  const [home] = input.pages;
  if (!home) return [];
  const out: Diagnosis = [];
  const add = (tag: DiagnosisTag, detail: string, source = home.url) => out.push({ tag, detail, source });
  if (new URL(home.url).protocol !== "https:") add("no-https", "The site is served over plain http, so browsers show “Not secure”.");
  const meta = tags(home.html, "meta").find((m) => (m.attrs.name ?? "").toLowerCase() === "viewport");
  if (!meta || !/width\s*=/i.test(meta.attrs.content ?? ""))
    add("no-viewport", "There is no mobile viewport setting, so phones show a shrunken desktop page.");
  const mobile = input.audit?.metrics.find((m) => m.device === "mobile");
  if (home.ms > 3000 || home.bytes > 2_000_000)
    add("slow", home.ms > 3000 ? `The home page took ${(home.ms / 1000).toFixed(1)} s to answer.` : `The home page is ${(home.bytes / 1e6).toFixed(1)} MB of HTML.`);
  else if (mobile && mobile.performance < 50)
    add("slow", `PageSpeed mobile performance is ${mobile.performance}/100.`, input.audit!.url);
  const b = builder(input.pages.map((p) => p.html).join("\n"), input.year);
  if (b) add("old-builder", `Looks like ${b}.`);
  const hasForm = input.pages.some((p) => {
    if (formEmbeds.test(p.html)) return true;
    return tags(withoutScripts(p.html), "form").some((f) => {
      if (/<textarea\b/i.test(f.inner)) return true;
      const fields = [...f.inner.matchAll(/<input\b([^>]*)>/gi)].map((m) => attrs(m[1]).type?.toLowerCase() ?? "text");
      return fields.filter((t) => ["text", "tel", "email"].includes(t)).length >= 2;
    });
  });
  if (!hasForm) add("no-contact-form", "No enquiry form was found on the pages that were read.");
  const hasBooking = input.pages.some(
    (p) =>
      pageLinks(p.html, p.url).some((l) => bookingText.test(l.text) || bookingHost.test(l.url)) ||
      tags(p.html, "a").some((a) => bookingHost.test(a.attrs.href ?? "")) ||
      tags(withoutScripts(p.html), "button").some((b2) => bookingText.test(plain(b2.inner.replace(/<[^>]+>/g, " ")))),
  );
  if (!hasBooking) add("no-booking", "No booking or appointment button was found.");
  if (input.broken.length)
    add("broken-links", `${input.broken.length} of ${input.checked} checked links return “not found”: ${input.broken.slice(0, 3).map(tidy).join(", ")}.`);
  return out;
}

const pitch: Record<DiagnosisTag, string> = {
  "no-https": "your website opens as “Not secure” in most browsers",
  "no-viewport": "your website is not set up for phones",
  slow: "your website takes a while to load",
  "old-builder": "your website looks like it is due for a refresh",
  "no-contact-form": "I couldn't find an enquiry form on your website",
  "no-booking": "I couldn't find a way to book online on your website",
  "broken-links": "a few links on your website lead to pages that no longer exist",
};
const order: DiagnosisTag[] = ["no-https", "no-viewport", "slow", "broken-links", "old-builder", "no-contact-form", "no-booking"];
/** One sentence for the first line of a pitch, or "" when nothing was found. Never invents a problem. */
export function pitchLine(e?: Enrichment) {
  const tag = order.find((t) => e?.diagnosis.some((d) => d.tag === t));
  return tag ? "While reviewing your website, I noticed " + pitch[tag] + "." : "";
}
