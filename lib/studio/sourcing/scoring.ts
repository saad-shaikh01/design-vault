import { z } from "zod";
import { db, rebuildLeadIndex } from "../store";
import { defaultWeights, diagnosisTags, getScoreWeights, scoreItems, setScoreWeights, type Lead, type ScoreWeights } from "../model";

const pts = z.coerce.number().int().min(-50).max(50);
const cap = z.coerce.number().int().min(0).max(100);
export const weightsSchema = z.object({
  siteGap: pts,
  hasWebsite: pts,
  reviews100: pts,
  reviews30: pts,
  rating4: pts,
  hasContact: pts,
  noContact: pts,
  services: pts,
  auditFinding: pts,
  auditCap: cap,
  diagnosis: z.object(Object.fromEntries(diagnosisTags.map((t) => [t, pts])) as Record<(typeof diagnosisTags)[number], typeof pts>),
  diagnosisCap: cap,
});

/** Labels and help text shown next to each weight in Settings. */
export const weightFields: { key: Exclude<keyof ScoreWeights, "diagnosis">; label: string; help: string; cap?: boolean }[] = [
  { key: "siteGap", label: "No usable website", help: "Website is missing, social-only or outdated. The strongest sign a business needs a new site." },
  { key: "hasWebsite", label: "Has a working website", help: "Smaller bonus: there is something to improve on." },
  { key: "reviews100", label: "100+ reviews", help: "An established business that can pay." },
  { key: "reviews30", label: "30–99 reviews", help: "A smaller but real customer base." },
  { key: "rating4", label: "Rating 4.0 or higher", help: "A business that cares about its reputation." },
  { key: "hasContact", label: "Has phone or email", help: "You can actually reach them." },
  { key: "noContact", label: "No contact details", help: "Use a negative number (for example −15) to push unreachable leads down." },
  { key: "services", label: "Services listed", help: "Enough information to write a specific pitch." },
  { key: "auditFinding", label: "Each website audit finding", help: "Added per finding from the PageSpeed or local audit." },
  { key: "auditCap", label: "Audit findings cap", help: "The most the audit can add in total.", cap: true },
  { key: "diagnosisCap", label: "Site check cap", help: "The most the automatic site checks can add in total.", cap: true },
];

export function scoringState() {
  return { weights: getScoreWeights(), defaults: defaultWeights, fields: weightFields, tags: diagnosisTags };
}
/** Saves the weights, then re-scores every lead (the index is derived data). */
export function saveWeights(input: unknown) {
  const w = weightsSchema.parse(input) as ScoreWeights;
  db()
    .prepare("INSERT INTO studio_settings(name,value) VALUES('score_weights',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify(w));
  setScoreWeights(w);
  return { leads: rebuildLeadIndex() };
}
export function resetWeights() {
  db().prepare("DELETE FROM studio_settings WHERE name='score_weights'").run();
  setScoreWeights(defaultWeights);
  return { leads: rebuildLeadIndex() };
}
/** Total and every contribution: "+35 No website, +10 4.5★ rating …". */
export function explain(l: Lead) {
  const items = scoreItems(l);
  return { items, total: Math.max(0, Math.min(100, items.reduce((n, i) => n + i.points, 0))), blocked: l.blocked };
}
