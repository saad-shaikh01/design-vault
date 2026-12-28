import { z } from "zod";
import { db } from "../store";
import { listAudit } from "./audit";
import { ackChecklist, isAcked } from "./checklist";
import { consentHistory, getConsent, saveConsent } from "./consent";
import { dncMatches } from "./dnc";
import { eraseLead, previewErase } from "./erase";
import { deleteExport, listExports, previewExport, writeExport } from "./export";
import { reapplyErasures } from "./reapply";
import { retentionPlan, runRetention } from "./retention";
import { CHECKLIST, EXAMPLE_RULES, getComplianceSettings, saveComplianceSettings } from "./settings";
import { tombstoneCount } from "./tombstone";

const id = z.string().trim().min(1).max(80);

export function complianceState() {
  return {
    settings: getComplianceSettings(),
    checklist: CHECKLIST,
    examples: EXAMPLE_RULES,
    exports: listExports(),
    audit: listAudit(60),
    tombstones: tombstoneCount(),
    dnc: dncMatches(10),
    retention: retentionPlan(),
    disclaimer:
      "These settings and records help you keep your own compliance notes. Studio does not know which laws apply to you and this is not legal advice: check the rules for each country you contact.",
  };
}
export function searchLeads(q: string) {
  const term = `%${q.trim().toLowerCase().replace(/[%_]/g, "")}%`;
  return db()
    .prepare("SELECT id,name,city,stage FROM leads_index WHERE lower(name) LIKE ? OR lower(search) LIKE ? ORDER BY name LIMIT 15")
    .all(term, term) as { id: string; name: string; city: string; stage: string }[];
}
export function leadView(leadId: string) {
  return { consent: getConsent(leadId), history: consentHistory(leadId), exportPreview: previewExport(leadId), erasePreview: previewErase(leadId) };
}

/** POST handler body for /api/studio/compliance. Returns the message and refreshed data. */
export function complianceOp(b: Record<string, unknown>) {
  const op = z.string().parse(b.op);
  let message = "";
  let extra: Record<string, unknown> = {};
  if (op === "settings") {
    saveComplianceSettings(b.settings);
    message = "Compliance settings saved";
  } else if (op === "consent") {
    saveConsent(id.parse(b.leadId), b.consent);
    message = "Consent record saved";
  } else if (op === "export") {
    // preview first: the export is written only when the owner confirms the preview
    if (b.confirm !== true) extra = { preview: previewExport(id.parse(b.leadId)) };
    else {
      const info = writeExport(id.parse(b.leadId));
      message = `Export saved as ${info.name}`;
      extra = { created: info };
    }
  } else if (op === "erase") {
    if (b.confirm !== true) extra = { preview: previewErase(id.parse(b.leadId)) };
    else {
      const r = eraseLead(id.parse(b.leadId), z.string().parse(b.token));
      message = `Lead erased: ${r.deleted.reduce((a, x) => a + x.rows, 0)} rows removed. A hashed do-not-contact key was kept.`;
      extra = { result: r };
    }
  } else if (op === "delete-export") {
    deleteExport(z.string().parse(b.name));
    message = "Export file deleted";
  } else if (op === "retention") {
    if (b.confirm !== true) extra = { plan: retentionPlan() };
    else {
      const r = runRetention(z.string().parse(b.token));
      message = `${r.erased} lost lead${r.erased === 1 ? "" : "s"} deleted` + (r.failed.length ? `, ${r.failed.length} failed` : "");
      extra = { result: r };
    }
  } else if (op === "reapply") {
    const r = reapplyErasures({ confirm: b.confirm === true });
    message = r.note || (r.dryRun ? `Preview: ${r.matches} lead(s) would be erased again` : `${r.erased} lead(s) erased again`);
    extra = { result: r };
  } else if (op === "checklist") {
    ackChecklist(id.parse(b.sequenceId), b.checked);
    message = "Checklist confirmed";
  } else throw Error("Action unavailable");
  return { message, ...extra, ...complianceState() };
}
export const checklistState = (sequenceId: string) => ({ required: getComplianceSettings().requireChecklist && !isAcked(sequenceId), items: CHECKLIST });
