import { profile, type Profile } from "../model";
import type { Table } from "./csv";

export const targets = [
  { key: "name", label: "Business name", required: true, hints: ["name", "business name", "business", "company", "title", "organisation", "organization"] },
  { key: "industry", label: "Industry", hints: ["industry", "category", "type", "sector", "niche"] },
  { key: "city", label: "City", hints: ["city", "town", "location", "area", "address"] },
  { key: "contact", label: "Contact person", hints: ["contact", "contact name", "owner", "person", "first name"] },
  { key: "email", label: "Email", hints: ["email", "e-mail", "email address", "mail"] },
  { key: "phone", label: "Phone", hints: ["phone", "telephone", "tel", "mobile", "phone number", "whatsapp"] },
  { key: "website", label: "Website", hints: ["website", "web", "url", "site", "domain", "homepage"] },
  { key: "services", label: "Services", hints: ["services", "service", "offer", "products"] },
  { key: "hours", label: "Opening hours", hints: ["hours", "opening hours", "open"] },
  { key: "about", label: "About", hints: ["about", "description", "notes", "summary"] },
  { key: "social", label: "Social profile", hints: ["social", "facebook", "instagram", "linkedin"] },
  { key: "rating", label: "Rating", hints: ["rating", "stars", "score"] },
  { key: "reviews", label: "Review count", hints: ["reviews", "review count", "user ratings", "ratings count"] },
  { key: "placeId", label: "Google place ID", hints: ["place id", "placeid", "place_id", "google id"] },
] as const;
export type TargetKey = (typeof targets)[number]["key"];
export type Mapping = Partial<Record<TargetKey, number>>;

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Best guess per field: exact header match first, then a header that contains the hint. */
export function suggestMapping(headers: string[]): Mapping {
  const out: Mapping = {};
  const used = new Set<number>();
  const heads = headers.map(squash);
  for (const pass of [0, 1])
    for (const t of targets) {
      if (out[t.key] !== undefined) continue;
      const hit = heads.findIndex(
        (h, i) =>
          !used.has(i) &&
          h !== "" &&
          t.hints.some((hint) => (pass === 0 ? h === hint : h.includes(hint) && hint.length > 2)),
      );
      if (hit >= 0) {
        out[t.key] = hit;
        used.add(hit);
      }
    }
  return out;
}

export type RowError = { row: number; field: string; message: string; value: string };
const control = /[\u0000-\u0008\u000b-\u001f\u007f]/g;
const clean = (v: string) => v.replace(control, "").replace(/<[^>]*>/g, "").trim();

function sanitize(key: TargetKey, raw: string) {
  const v = clean(raw);
  if (!v) return v;
  if (key === "website" || key === "social") return /^https?:\/\//i.test(v) ? v : /^[\w-]+(\.[\w-]+)+(\/|$)/.test(v) ? "https://" + v : v;
  if (key === "rating") return v.replace(",", ".").replace(/[^\d.]/g, "");
  if (key === "reviews") return v.replace(/[^\d]/g, "");
  if (key === "email") return v.toLowerCase();
  return v;
}

/** Maps rows to profiles. Invalid rows are reported (with the 1-based line number of the file), never thrown. */
export function mapRows(table: Table, mapping: Mapping, defaults: { source?: string; industry?: string; city?: string } = {}) {
  if (mapping.name === undefined) throw Error("Choose the column that holds the business name");
  const valid: { row: number; profile: Profile }[] = [];
  const errors: RowError[] = [];
  table.rows.forEach((cells, i) => {
    const row = i + 2; // header is line 1
    const input: Record<string, string> = { source: defaults.source || "Import" };
    if (defaults.industry) input.industry = defaults.industry;
    if (defaults.city) input.city = defaults.city;
    for (const t of targets) {
      const col = mapping[t.key];
      if (col === undefined) continue;
      const v = sanitize(t.key, cells[col] ?? "");
      if (v) input[t.key] = v;
    }
    if (cells.length > table.headers.length && cells.slice(table.headers.length).some(Boolean)) {
      errors.push({ row, field: "row", message: "More cells than headers; check for an unquoted comma", value: "" });
      return;
    }
    const parsed = profile.safeParse(input);
    if (parsed.success) valid.push({ row, profile: parsed.data });
    else {
      const issue = parsed.error.issues[0];
      const field = String(issue.path[0] ?? "row");
      errors.push({ row, field, message: field === "name" ? "Business name is missing" : issue.message, value: (input[field] ?? "").slice(0, 80) });
    }
  });
  return { valid, errors };
}

export function errorReportCsv(errors: RowError[]) {
  const q = (v: string | number) => {
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // never let a cell run as a formula in a spreadsheet
    return '"' + s.replaceAll('"', '""') + '"';
  };
  return ["Line,Field,Problem,Value", ...errors.map((e) => [e.row, e.field, e.message, e.value].map(q).join(","))].join("\r\n");
}
