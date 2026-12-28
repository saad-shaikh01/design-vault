import type { Lead } from "../model";
import { getSettings } from "../messaging/settings";
import { normalisePhone } from "../messaging/whatsapp";
import { getComplianceSettings, type Rule } from "./settings";

/** The owner's rule for a lead: the longest dialling code that its phone number starts with. */
export function ruleFor(l: Lead, rules = getComplianceSettings().rules): Rule | undefined {
  if (!rules.length) return undefined;
  const p = normalisePhone(l.profile.phone, getSettings().defaultCountry);
  if (!p.ok) return undefined;
  return rules.filter((r) => p.digits.startsWith(r.dial)).sort((a, b) => b.dial.length - a.dial.length)[0];
}
const hourIn = (at: Date, timezone: string) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" }).format(at));

/** True while the lead's local time is inside the owner's quiet hours (the window may wrap midnight). */
export function inQuietHours(at: Date, r: Rule) {
  const h = hourIn(at, r.timezone);
  if (r.quietStart === r.quietEnd) return false;
  return r.quietStart < r.quietEnd ? h >= r.quietStart && h < r.quietEnd : h >= r.quietStart || h < r.quietEnd;
}
export function quietBlock(l: Lead, at: Date) {
  const r = ruleFor(l);
  if (!r || !inQuietHours(at, r)) return null;
  return `Quiet hours for ${r.label}: ${r.quietStart}:00–${r.quietEnd}:00 (${r.timezone})`;
}
/** Extra footer line for an email to this lead: the matching rule's, else the default (may be empty). */
export function extraFooter(l: Lead) {
  const s = getComplianceSettings();
  return (ruleFor(l, s.rules)?.footer || s.defaultFooter).trim();
}
