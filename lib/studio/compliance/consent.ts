import { z } from "zod";
import { db, get } from "../store";
import { getComplianceSettings } from "./settings";

export type Consent = {
  leadId: string;
  source: string;
  basis: string;
  basisNote: string;
  jurisdiction: string;
  collectedAt: string;
  updatedAt: string;
  recorded: boolean;
};
export type ConsentEvent = { ts: string; event: string; detail: string };

const input = z.object({
  source: z.string().trim().max(300).default(""),
  basis: z.string().trim().max(200).default(""),
  basisNote: z.string().trim().max(1000).default(""),
  jurisdiction: z.string().trim().max(120).default(""),
  collectedAt: z.string().trim().max(40).default(""),
});

/** The stored record, or a default built from the lead's own source and creation date (marked as not recorded). */
export function getConsent(leadId: string): Consent {
  const row = db().prepare("SELECT * FROM consent_records WHERE lead_id=?").get(leadId) as
    | { source: string; basis: string; basis_note: string; jurisdiction: string; collected_at: string; updated_at: string }
    | undefined;
  if (row)
    return { leadId, source: row.source, basis: row.basis, basisNote: row.basis_note, jurisdiction: row.jurisdiction, collectedAt: row.collected_at, updatedAt: row.updated_at, recorded: true };
  const l = get(leadId);
  const s = getComplianceSettings();
  return {
    leadId,
    source: l.profile.source,
    basis: s.defaultBasis,
    basisNote: "",
    jurisdiction: s.defaultJurisdiction,
    collectedAt: l.created.slice(0, 10),
    updatedAt: "",
    recorded: false,
  };
}
export function saveConsent(leadId: string, raw: unknown, now = new Date()) {
  get(leadId);
  const v = input.parse(raw);
  if (v.collectedAt && Number.isNaN(Date.parse(v.collectedAt))) throw Error("Enter the date the data was collected as YYYY-MM-DD");
  const had = !!db().prepare("SELECT 1 FROM consent_records WHERE lead_id=?").get(leadId);
  db()
    .prepare(
      `INSERT INTO consent_records(lead_id,source,basis,basis_note,jurisdiction,collected_at,updated_at) VALUES(?,?,?,?,?,?,?)
       ON CONFLICT(lead_id) DO UPDATE SET source=excluded.source,basis=excluded.basis,basis_note=excluded.basis_note,jurisdiction=excluded.jurisdiction,collected_at=excluded.collected_at,updated_at=excluded.updated_at`,
    )
    .run(leadId, v.source, v.basis, v.basisNote, v.jurisdiction, v.collectedAt, now.toISOString());
  logConsent(leadId, had ? "updated" : "recorded", [v.basis && `basis: ${v.basis}`, v.source && `source: ${v.source}`].filter(Boolean).join(" · "), now);
  return getConsent(leadId);
}
export function logConsent(leadId: string, event: string, detail = "", now = new Date()) {
  db().prepare("INSERT INTO consent_log(lead_id,ts,event,detail) VALUES(?,?,?,?)").run(leadId, now.toISOString(), event, detail.slice(0, 300));
}
/** Consent and opt-out history: the consent log plus consent/opt-out rows of the activity timeline, newest first. */
export function consentHistory(leadId: string): ConsentEvent[] {
  const a = db()
    .prepare("SELECT ts,type,detail FROM activity WHERE lead_id=? AND (type IN ('consent','optout','opt-out','unsubscribe') OR lower(detail) LIKE '%opt-out%' OR lower(detail) LIKE '%unsubscrib%')")
    .all(leadId) as { ts: string; type: string; detail: string }[];
  const c = db().prepare("SELECT ts,event,detail FROM consent_log WHERE lead_id=?").all(leadId) as { ts: string; event: string; detail: string }[];
  return [...a.map((r) => ({ ts: r.ts, event: r.type, detail: r.detail })), ...c]
    .sort((x, y) => (x.ts < y.ts ? 1 : -1))
    .slice(0, 100);
}
