import { db } from "../store";

/** Appends a row to the activity timeline (kept here so crm modules never import the workspace layer). */
export function record(leadId: string, type: string, detail: string, ts = new Date().toISOString()) {
  db().prepare("INSERT INTO activity(lead_id,ts,type,detail) VALUES(?,?,?,?)").run(leadId, ts, type, detail.slice(0, 500));
}

/** One line of untrusted text: control and bidi-override characters removed, whitespace collapsed, shortened. */
export function oneLine(v: string, max = 200) {
  const s = v
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}
