/** Masks secrets before anything is logged or returned in an error. Never log raw request headers or env values. */
const SECRET_ENV = /(PASSWORD|PASS|SECRET|TOKEN|KEY|SIGNING)/i;
const MASK = "[redacted]";

export function secretValues(env: Record<string, string | undefined> = process.env) {
  return Object.entries(env)
    .filter(([k, v]) => SECRET_ENV.test(k) && typeof v === "string" && v.length >= 6)
    .map(([, v]) => v as string)
    .sort((a, b) => b.length - a.length);
}
export function redact(input: unknown, env: Record<string, string | undefined> = process.env) {
  let s = input instanceof Error ? input.message : String(input);
  for (const v of secretValues(env)) s = s.split(v).join(MASK);
  return s
    .replace(/\b(Basic|Bearer)\s+[A-Za-z0-9+/=._~-]{8,}/gi, "$1 " + MASK)
    .replace(/([?&](?:key|api_key|apikey|token|access_token|secret|password)=)[^&\s"']+/gi, "$1" + MASK)
    .replace(/\b[a-f0-9]{48}\b/g, MASK); // pitch and unsubscribe tokens are credentials
}
