import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, get, save } from "../store";
import { log, stages, type Lead } from "../model";
import { moveStage } from "../api/bulk";
import { addCrmTask } from "./tasks";
import { oneLine, record } from "./util";

/** Call log and meeting log. Outcomes can advance the stage (never backwards) and create a follow-up task. */
export const callOutcomes = ["no_answer", "voicemail", "spoke", "callback", "interested", "not_interested", "wrong_number"] as const;
export const meetingOutcomes = ["scheduled", "held", "no_show", "rescheduled", "cancelled"] as const;
export type Interaction = {
  id: string;
  lead_id: string;
  contact_id: string | null;
  kind: "call" | "meeting";
  ts: string;
  outcome: string;
  duration_min: number;
  title: string;
  note: string;
};

const base = {
  at: z.iso.datetime({ offset: true }).optional(),
  contactId: z.string().max(80).nullish(),
  durationMin: z.number().int().min(0).max(1440).default(0),
  note: z.string().trim().max(2000).default(""),
  followUp: z.union([z.iso.date(), z.literal("")]).default(""),
};
export const callInput = z.object({ ...base, outcome: z.enum(callOutcomes) });
export const meetingInput = z.object({
  ...base,
  outcome: z.enum(meetingOutcomes),
  title: z.string().trim().max(120).default("Meeting"),
});

const rank = (s: string) => stages.indexOf(s as (typeof stages)[number]);
/** Moves the lead forward only: leads that are won, lost or already further along stay where they are. */
function advance(l: Lead, to: (typeof stages)[number]) {
  if (l.blocked || l.stage === "Lost" || rank(l.stage) >= rank(to) || rank(l.stage) > rank("Proposal")) return false;
  return moveStage(l, to);
}

export function logInteraction(leadId: string, kind: "call" | "meeting", input: unknown, now = new Date()) {
  const l = get(leadId);
  const i = kind === "call" ? callInput.parse(input) : meetingInput.parse(input);
  if (i.contactId && !db().prepare("SELECT 1 FROM contacts WHERE id=? AND lead_id=?").get(i.contactId, leadId))
    throw Error("Contact not found for this lead");
  const id = randomUUID();
  const ts = i.at ?? now.toISOString();
  const title = kind === "meeting" ? (i as z.infer<typeof meetingInput>).title : "";
  db()
    .prepare("INSERT INTO interactions(id,lead_id,contact_id,kind,ts,outcome,duration_min,title,note,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
    .run(id, leadId, i.contactId ?? null, kind, ts, i.outcome, i.durationMin, title, i.note, now.toISOString());
  const label = i.outcome.replaceAll("_", " ");
  record(leadId, kind, (kind === "call" ? "Call · " : "Meeting · " + title + " · ") + label + (i.note ? " · " + oneLine(i.note, 120) : ""), ts);
  let changed = false;
  if (kind === "call" && i.outcome === "interested") changed = advance(l, "Interested");
  if (kind === "meeting" && (i.outcome === "held" || i.outcome === "scheduled")) changed = advance(l, "Meeting");
  if (i.followUp && !l.blocked && l.follow !== i.followUp) {
    l.follow = i.followUp;
    log(l, "Follow up " + i.followUp);
    changed = true;
  }
  if (kind === "call" && i.outcome === "wrong_number") {
    log(l, "Call · wrong number, check the phone number");
    changed = true;
  }
  if (changed) save(l);
  if (i.followUp && !l.blocked)
    addCrmTask(leadId, { title: (kind === "call" ? "Call back · " : "Follow up meeting · ") + l.profile.name, due: i.followUp, kind: "reminder", contactId: i.contactId }, now);
  return id;
}

export function deleteInteraction(leadId: string, id: string) {
  if (!db().prepare("DELETE FROM interactions WHERE id=? AND lead_id=?").run(id, leadId).changes) throw Error("Entry not found for this lead");
  record(leadId, "interaction", "Log entry removed");
}

export const interactionsFor = (leadId: string) =>
  db().prepare("SELECT id,lead_id,contact_id,kind,ts,outcome,duration_min,title,note FROM interactions WHERE lead_id=? ORDER BY ts DESC, rowid DESC").all(leadId) as Interaction[];
