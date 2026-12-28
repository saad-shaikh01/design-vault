/**
 * Everything that crosses the provider boundary goes through here: redact personal details on the way out,
 * sanitise model text on the way back. Model output is untrusted.
 */

const EMAIL = /[^\s@<>()[\]",;:]+@[^\s@<>()[\]",;:]+\.[^\s@<>()[\]",;:]+/g;
const URL_LIKE = /\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi;
const BARE_DOMAIN = /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|uk|pk|in|app|dev|xyz|info|biz|me|ly|gl|link)(?:\/[^\s]*)?\b/gi;
const PHONE = /(?:\+|00)?\d[\d\s().-]{5,}\d/g;

/** Replaces emails, links and phone-like numbers in text that is about to be sent to a provider. */
export function redact(text: string, max = 1500) {
  return String(text ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(EMAIL, "[email]")
    .replace(URL_LIKE, "[link]")
    .replace(BARE_DOMAIN, "[link]")
    .replace(PHONE, (m) => (m.replace(/\D/g, "").length >= 7 ? "[phone]" : m))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Strip fields that came from untrusted sources (scraped text) down to plain, short text. */
export const clip = (v: unknown, max: number) => redact(typeof v === "string" ? v : "", max);

export type Cleaned = { text: string; changed: boolean };

/**
 * Plain-text sanitiser for model output: no markup, no links, no contact details, no template placeholders,
 * no control characters. `changed` tells the owner something was removed.
 */
export function sanitise(raw: unknown, max: number): Cleaned {
  const input = typeof raw === "string" ? raw : "";
  const text = input
    .replace(/<(script|style|iframe|object)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:lt|gt|amp|quot|#\d+|#x[0-9a-f]+);/gi, " ")
    .replace(/\{\{[^}]*\}\}|\{[a-z_]+\}|\[\[[^\]]*\]\]/gi, "")
    .replace(/[`*#>|~]+/g, "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(EMAIL, "")
    .replace(URL_LIKE, "")
    .replace(BARE_DOMAIN, "")
    .replace(PHONE, (m) => (m.replace(/\D/g, "").length >= 7 ? "" : m))
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max)
    .trim();
  return { text, changed: text !== input.trim().slice(0, max).trim() };
}
