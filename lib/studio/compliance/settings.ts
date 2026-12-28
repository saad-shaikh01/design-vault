import { z } from "zod";
import { db } from "../store";

/**
 * Owner-configured compliance settings. Studio ships no jurisdiction rules of its own: every value below is
 * something the owner chose. Nothing here is legal advice.
 */
const hour = z.coerce.number().int().min(0).max(23);
const tz = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((v) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: v });
      return true;
    } catch {
      return false;
    }
  }, "Unknown time zone");
export const rule = z.object({
  id: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(80),
  /** International dialling code without + (for example 44). Matches a lead's phone number; empty rules never match. */
  dial: z.string().trim().regex(/^\d{1,4}$/, "Use digits only, for example 44"),
  timezone: tz,
  quietStart: hour,
  quietEnd: hour,
  /** Extra footer line added to emails to leads matching this rule. */
  footer: z.string().trim().max(400).default(""),
  /** The owner's own note about the local rules. Studio does not interpret it. */
  note: z.string().trim().max(400).default(""),
});
export type Rule = z.infer<typeof rule>;
export const complianceSettings = z.object({
  rules: z.array(rule).max(40).default([]),
  defaultFooter: z.string().trim().max(400).default(""),
  /** Lost leads are listed for deletion after this many days (0 = off). Nothing is deleted without a confirmed run. */
  retentionDays: z.coerce.number().int().min(0).max(3650).refine((v) => v === 0 || v >= 30, "Use 0 (off) or at least 30 days").default(0),
  /** Ask for the pre-send checklist before the first batch of every sequence is approved. */
  requireChecklist: z.boolean().default(false),
  /** Lawful basis the owner normally relies on, shown as the default in the consent form. */
  defaultBasis: z.string().trim().max(200).default(""),
  defaultJurisdiction: z.string().trim().max(120).default(""),
});
export type ComplianceSettings = z.infer<typeof complianceSettings>;

export const CHECKLIST = [
  "I have a lawful way to contact these people in the country they are in (consent, legitimate interest or another basis I have checked).",
  "The sender name and postal address in Settings are correct and appear in every email.",
  "Every email carries a working unsubscribe link and I will honour opt-outs straight away.",
  "I have removed anyone who asked not to be contacted (do-not-contact list imported).",
  "I read the first messages in the batch and they are accurate, not misleading and not pretending to be a personal reply.",
  "I know where to record and answer data requests (export, erase) from the Compliance page.",
] as const;

export const EXAMPLE_RULES: Omit<Rule, "id">[] = [
  { label: "Example · United Kingdom", dial: "44", timezone: "Europe/London", quietStart: 20, quietEnd: 8, footer: "", note: "Example only. Check the current rules yourself." },
  { label: "Example · United States", dial: "1", timezone: "America/New_York", quietStart: 21, quietEnd: 8, footer: "", note: "Example only. Time zones differ by state." },
  { label: "Example · Germany", dial: "49", timezone: "Europe/Berlin", quietStart: 20, quietEnd: 8, footer: "", note: "Example only. Check the current rules yourself." },
];

export function getComplianceSettings(): ComplianceSettings {
  const row = db().prepare("SELECT value FROM studio_settings WHERE name='compliance'").get() as { value: string } | undefined;
  let stored: unknown = {};
  try {
    stored = row ? JSON.parse(row.value) : {};
  } catch {
    stored = {};
  }
  const parsed = complianceSettings.safeParse(stored);
  return parsed.success ? parsed.data : complianceSettings.parse({});
}
export function saveComplianceSettings(input: unknown) {
  const next = complianceSettings.parse(input);
  const ids = new Set<string>();
  for (const r of next.rules) {
    if (ids.has(r.id)) throw Error("Rule ids must be unique");
    ids.add(r.id);
  }
  db()
    .prepare("INSERT INTO studio_settings(name,value) VALUES('compliance',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify(next));
  return next;
}
