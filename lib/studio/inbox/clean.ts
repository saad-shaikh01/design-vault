/**
 * Inbound text is untrusted. Everything stored from an email or WhatsApp message goes through here first:
 * plain text only (no markup survives), control and direction-override characters removed, quoted history
 * and signatures trimmed, length capped. The UI renders it as text, never as HTML, and nothing in it is
 * ever executed or followed.
 */
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

/** Removes markup from an HTML email body when no plain-text part exists. */
export function htmlToText(html: string) {
  return html
    .replace(/<(script|style|head|title)[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6])\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 31 && code < 0x10ffff ? String.fromCodePoint(code) : " ";
      }
      return ENTITIES[e.toLowerCase()] ?? " ";
    });
}

/** Control characters, zero-width and bidi override characters (they can hide or reorder text). */
const INVISIBLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

const QUOTE_START = [
  /^on .{5,200}wrote:?\s*$/i,
  /^le .{5,200}a écrit\s*:?\s*$/i,
  /^el .{5,200}escribió:?\s*$/i,
  /^am .{5,200}schrieb .*:?\s*$/i,
  /^-{2,}\s*(original message|forwarded message|ursprüngliche nachricht|message d'origine)/i,
  /^_{5,}\s*$/,
  /^from:\s.+/i,
  /^sent from my /i,
  /^get outlook for /i,
];

export const MAX_BODY = 8000;

/** Plain, bounded, safe text for the inbox. Falls back to the whole text when trimming would leave nothing. */
export function cleanBody(text: string, html = "") {
  const t = (text && text.trim() ? text : htmlToText(html)).replace(/\r\n?/g, "\n").replace(INVISIBLE, "");
  const lines = t.split("\n");
  const kept: string[] = [];
  for (const line of lines) {
    if (QUOTE_START.some((r) => r.test(line.trim()))) break;
    if (/^\s*>/.test(line)) continue;
    kept.push(line.replace(/[ \t]+$/g, ""));
  }
  let trimmed = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!trimmed) trimmed = t.replace(/\n{3,}/g, "\n\n").trim();
  return trimmed.slice(0, MAX_BODY);
}

/** One line, no control characters: for subjects, names and addresses. */
export const cleanLine = (v: string, max = 200) =>
  (v ?? "").replace(INVISIBLE, "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export const snippet = (v: string, max = 120) => cleanLine(v, max * 3).slice(0, max);

/** The address inside "Name <a@b.com>" or a bare address, lower case, or "" when it is not a valid address. */
export function addressOf(v: string) {
  const m = /<([^<>\s]+@[^<>\s]+)>/.exec(v) ?? /([^\s<>"',;]+@[^\s<>"',;]+)/.exec(v);
  const a = (m?.[1] ?? "").trim().toLowerCase().replace(/[.,;:]+$/, "");
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a) && a.length <= 254 ? a : "";
}
