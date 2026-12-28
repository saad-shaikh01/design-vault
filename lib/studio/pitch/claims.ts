/**
 * Fabricated-claim detector for generated demo and pitch material. A demo may only state facts the owner
 * holds for this business: any review, rating, award, price, guarantee, certification or "years" claim that
 * is not present in the supplied facts is a finding, and the demo is not published while findings remain.
 */
export type Claim = { rule: string; text: string };
const RULES: [string, RegExp][] = [
  ["review", /\b(testimonials?|customer reviews?|what (our )?(clients|customers) say|reviews? from)\b|[“"][^”"]{12,}[”"]\s*[—–-]\s*[A-Z][a-z]+/i],
  ["rating", /[★⭐]|\b\d(\.\d)?\s*(\/\s*5|out of 5|stars?)\b|\b(five|5)[- ]star\b/i],
  ["award", /\b(award[- ]winning|awarded|best (in|of)\b|#\s?1\b|number one|top[- ]rated|voted)\b/i],
  ["price", /(?:[$£€₨]|\b(?:usd|gbp|eur|pkr|rs\.?)\s?)\d[\d,.]*|\b\d[\d,.]*\s?(?:usd|gbp|eur|pkr)\b|\bfrom\s+\d+\s*\/\s*(month|mo|hour)\b/i],
  ["guarantee", /\b(100%\s*(satisf|guarantee)|money[- ]back|guaranteed?\b|risk[- ]free)\b/i],
  ["certification", /\b(certified|accredited|licensed and insured|iso\s?\d{4,5}|gold standard)\b/i],
  ["experience", /\b(\d{1,3}\+?\s*years?\b(?!\s*(old|ago))|since\s+(19|20)\d{2}|established\s+(in\s+)?(19|20)\d{2}|over\s+\d[\d,]*\s*(clients|customers|projects|patients|happy))/i],
];

const visible = (html: string) =>
  html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** `facts` are texts the owner really holds for this business (profile fields, audit findings, approved copy). */
export function findClaims(html: string, facts: string[]): Claim[] {
  const text = visible(html),
    known = norm(facts.join(" \n "));
  const out: Claim[] = [];
  for (const [rule, re] of RULES) {
    for (const m of text.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"))) {
      const hit = norm(m[0]);
      if (hit && known.includes(hit)) continue;
      out.push({ rule, text: text.slice(Math.max(0, m.index - 20), m.index + m[0].length + 20).trim() });
      if (out.length > 50) return out;
    }
  }
  return out;
}
