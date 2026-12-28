import { createHash } from "node:crypto";
import { db } from "../store";
import { audit } from "./audit";
import { eraseLead, previewErase } from "./erase";
import { getComplianceSettings } from "./settings";
import { salt } from "./keys";

export type Candidate = { id: string; name: string; stage: string; lastActivity: string; ageDays: number };
export type RetentionPlan = { enabled: boolean; days: number; candidates: Candidate[]; token: string; skippedOpenTasks: number };
const DAY = 86400000;

/** Lost leads with no activity for N days and no open task. Read-only: this is the dry run. */
export function retentionPlan(now = new Date(), days = getComplianceSettings().retentionDays): RetentionPlan {
  if (!days) return { enabled: false, days: 0, candidates: [], token: "", skippedOpenTasks: 0 };
  const cutoff = new Date(now.getTime() - days * DAY).toISOString();
  const rows = db()
    .prepare(
      `SELECT id,name,stage,CASE WHEN last_activity!='' THEN last_activity WHEN updated_at!='' THEN updated_at ELSE created END AS seen,
        EXISTS(SELECT 1 FROM tasks t WHERE t.lead_id=leads_index.id AND t.done=0) AS open
       FROM leads_index WHERE stage='Lost' ORDER BY seen LIMIT 500`,
    )
    .all() as { id: string; name: string; stage: string; seen: string; open: number }[];
  const due = rows.filter((r) => r.seen && r.seen < cutoff);
  const candidates = due
    .filter((r) => !r.open)
    .map((r) => ({ id: r.id, name: r.name, stage: r.stage, lastActivity: r.seen, ageDays: Math.floor((now.getTime() - Date.parse(r.seen)) / DAY) }));
  return {
    enabled: true,
    days,
    candidates,
    skippedOpenTasks: due.filter((r) => r.open).length,
    token: createHash("sha256").update(salt() + days + candidates.map((c) => c.id).join(",")).digest("hex").slice(0, 32),
  };
}
/** Deletes the planned leads. Refuses unless `token` matches a plan made just now with the same settings (dry run first). */
export function runRetention(token: string, now = new Date()) {
  const plan = retentionPlan(now);
  if (!plan.enabled) throw Error("Retention is off");
  if (!token || token !== plan.token) throw Error("The list changed since the preview. Preview again before deleting.");
  let erased = 0;
  const failed: string[] = [];
  for (const c of plan.candidates) {
    try {
      eraseLead(c.id, previewErase(c.id).token, { reason: `retention ${plan.days} days`, now });
      erased++;
    } catch {
      failed.push(c.id);
    }
  }
  audit("retention", "", { days: plan.days, erased, failed: failed.length }, now);
  return { erased, failed };
}
