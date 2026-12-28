/**
 * WhatsApp helpers (P5): phone normalisation to E.164 and the wa.me link builder.
 * Pure functions, no network and no settings access.
 */

export type Country = { iso: string; name: string; dial: string };
/** Countries offered as the default for numbers written without a country code. */
export const COUNTRIES: Country[] = [
  { iso: "PK", name: "Pakistan", dial: "92" },
  { iso: "IN", name: "India", dial: "91" },
  { iso: "BD", name: "Bangladesh", dial: "880" },
  { iso: "LK", name: "Sri Lanka", dial: "94" },
  { iso: "AE", name: "United Arab Emirates", dial: "971" },
  { iso: "SA", name: "Saudi Arabia", dial: "966" },
  { iso: "QA", name: "Qatar", dial: "974" },
  { iso: "KW", name: "Kuwait", dial: "965" },
  { iso: "OM", name: "Oman", dial: "968" },
  { iso: "BH", name: "Bahrain", dial: "973" },
  { iso: "GB", name: "United Kingdom", dial: "44" },
  { iso: "IE", name: "Ireland", dial: "353" },
  { iso: "US", name: "United States", dial: "1" },
  { iso: "CA", name: "Canada", dial: "1" },
  { iso: "AU", name: "Australia", dial: "61" },
  { iso: "NZ", name: "New Zealand", dial: "64" },
  { iso: "DE", name: "Germany", dial: "49" },
  { iso: "FR", name: "France", dial: "33" },
  { iso: "ES", name: "Spain", dial: "34" },
  { iso: "IT", name: "Italy", dial: "39" },
  { iso: "NL", name: "Netherlands", dial: "31" },
  { iso: "TR", name: "Türkiye", dial: "90" },
  { iso: "EG", name: "Egypt", dial: "20" },
  { iso: "NG", name: "Nigeria", dial: "234" },
  { iso: "KE", name: "Kenya", dial: "254" },
  { iso: "ZA", name: "South Africa", dial: "27" },
  { iso: "ID", name: "Indonesia", dial: "62" },
  { iso: "MY", name: "Malaysia", dial: "60" },
  { iso: "SG", name: "Singapore", dial: "65" },
  { iso: "PH", name: "Philippines", dial: "63" },
  { iso: "BR", name: "Brazil", dial: "55" },
  { iso: "MX", name: "Mexico", dial: "52" },
];
export const COUNTRY_ISOS = COUNTRIES.map((c) => c.iso);

export type Phone = { ok: true; e164: string; digits: string } | { ok: false; reason: string };

/**
 * Normalises a phone number as typed by a business to E.164 (+<country><number>).
 * - "+44 7700 900123", "0044 7700 900123": international, used as written
 * - "07700 900123" with default country GB: the national trunk 0 is dropped and +44 added
 * - "+44 (0)7700 900123": the "(0)" is dropped
 * Without a "+" or "00" and without a default country the number is rejected, never guessed.
 */
export function normalisePhone(raw: string, defaultCountry = ""): Phone {
  const text = String(raw ?? "")
    .replace(/\s*(ext\.?|extension|x|#)\s*\d+\s*$/i, "")
    .replace(/\(\s*0\s*\)/g, "")
    .trim();
  if (!text) return { ok: false, reason: "No phone number" };
  if (/[^\d\s()+.\-–/]/.test(text)) return { ok: false, reason: "The phone number contains letters or symbols" };
  const plus = text.startsWith("+");
  let digits = text.replace(/\D/g, "");
  if (!digits) return { ok: false, reason: "No phone number" };
  let intl: string;
  if (plus) intl = digits;
  else if (digits.startsWith("00")) intl = digits.slice(2);
  else {
    const c = COUNTRIES.find((x) => x.iso === defaultCountry);
    if (!c)
      return { ok: false, reason: "Add the country code (+44…) or choose a default country in Settings" };
    if (digits.startsWith("0")) intl = c.dial + digits.replace(/^0+/, "");
    else if (digits.startsWith(c.dial) && digits.length >= c.dial.length + 9) intl = digits;
    else intl = c.dial + digits;
  }
  digits = intl;
  if (!/^[1-9]\d{7,14}$/.test(digits))
    return { ok: false, reason: "That is not a valid international phone number (8 to 15 digits after the country code)" };
  return { ok: true, e164: "+" + digits, digits };
}

/** Longest URL handed to the browser; WhatsApp and most browsers handle about 2000 characters safely. */
export const MAX_LINK = 2000;
export type WaLink = { url: string; truncated: boolean; text: string };

/** Message text as it will be sent: unix line breaks, no control characters. */
export const cleanText = (t: string) =>
  t
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim();

/**
 * Builds https://wa.me/<number>?text=<encoded message>. The text is URL-encoded as UTF-8 (emoji,
 * Urdu, line breaks). Text that would make the URL longer than MAX_LINK is cut at a word boundary
 * and ends with "…"; `truncated` tells the UI to warn and offer the full text for copying.
 */
export function waLink(e164: string, text: string): WaLink {
  const digits = e164.replace(/\D/g, "");
  if (!/^[1-9]\d{7,14}$/.test(digits)) throw Error("Invalid WhatsApp number");
  const base = `https://wa.me/${digits}`;
  const clean = cleanText(text);
  if (!clean) return { url: base, truncated: false, text: "" };
  const url = (t: string) => `${base}?text=${encodeURIComponent(t)}`;
  if (url(clean).length <= MAX_LINK) return { url: url(clean), truncated: false, text: clean };
  const chars = Array.from(clean);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (url(chars.slice(0, mid).join("") + "…").length <= MAX_LINK) lo = mid;
    else hi = mid - 1;
  }
  let cut = chars.slice(0, lo).join("");
  const space = cut.search(/\s\S*$/);
  if (space > cut.length / 2) cut = cut.slice(0, space);
  const out = cut.trimEnd() + "…";
  return { url: url(out), truncated: true, text: out };
}

export type CloudConfig = { token: string; phoneId: string; version: string };
/** Cloud API credentials from the server environment, or null when anything is missing or malformed. */
export function cloudConfig(env: NodeJS.ProcessEnv = process.env): CloudConfig | null {
  const token = env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneId = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const version = env.WHATSAPP_API_VERSION?.trim() || "v21.0";
  if (env.WHATSAPP_MODE?.trim() !== "cloud" || !token || !phoneId) return null;
  if (!/^\d{5,30}$/.test(phoneId) || !/^v\d{1,2}\.\d{1,2}$/.test(version)) return null;
  return { token, phoneId, version };
}
/** Environment entries the Cloud API needs that are not set. Names only, never values. */
export function missingCloudEnv(env: NodeJS.ProcessEnv = process.env) {
  const out: string[] = [];
  if (env.WHATSAPP_MODE?.trim() !== "cloud") out.push("WHATSAPP_MODE=cloud (server environment)");
  if (!env.WHATSAPP_ACCESS_TOKEN?.trim()) out.push("WHATSAPP_ACCESS_TOKEN (server environment)");
  if (!env.WHATSAPP_PHONE_NUMBER_ID?.trim()) out.push("WHATSAPP_PHONE_NUMBER_ID (server environment)");
  return out;
}
