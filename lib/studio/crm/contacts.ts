import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, get, transaction } from "../store";
import { record } from "./util";

/** Several people per business, each with a role, a best channel and a time zone. */
export const bestChannels = ["", "email", "whatsapp", "phone", "instagram", "linkedin", "in_person"] as const;
export type Contact = {
  id: string;
  lead_id: string;
  name: string;
  role: string;
  email: string;
  phone: string;
  best_channel: string;
  timezone: string;
  is_primary: number;
  note: string;
  created_at: string;
  updated_at: string;
};
export const MAX_CONTACTS = 25;

export const validZone = (v: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: v });
    return true;
  } catch {
    return false;
  }
};
const plain = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    // control and bidi-override characters never belong in a name or note
    .transform((v) => v.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ""))
    .default("");
export const contactInput = z.object({
  name: z.string().trim().min(1).max(120),
  role: plain(80),
  email: z.union([z.email(), z.literal("")]).default(""),
  phone: plain(40),
  bestChannel: z.enum(bestChannels).default(""),
  timezone: z
    .string()
    .trim()
    .max(60)
    .refine((v) => v === "" || validZone(v), "Unknown time zone")
    .default(""),
  note: plain(500),
  primary: z.boolean().default(false),
});

export const contactsFor = (leadId: string) =>
  db()
    .prepare("SELECT * FROM contacts WHERE lead_id=? ORDER BY is_primary DESC, created_at, rowid")
    .all(leadId) as Contact[];

function mustOwn(leadId: string, id: string) {
  const row = db().prepare("SELECT * FROM contacts WHERE id=? AND lead_id=?").get(id, leadId) as Contact | undefined;
  if (!row) throw Error("Contact not found for this lead");
  return row;
}
const primaryOf = (leadId: string) => !!db().prepare("SELECT 1 FROM contacts WHERE lead_id=? AND is_primary=1").get(leadId);

export function addContact(leadId: string, input: unknown, now = new Date()) {
  get(leadId);
  const c = contactInput.parse(input);
  const n = (db().prepare("SELECT count(*) n FROM contacts WHERE lead_id=?").get(leadId) as { n: number }).n;
  if (n >= MAX_CONTACTS) throw Error(`A business can have at most ${MAX_CONTACTS} contacts`);
  const id = randomUUID();
  transaction(() => {
    const primary = c.primary || !primaryOf(leadId);
    if (primary) db().prepare("UPDATE contacts SET is_primary=0 WHERE lead_id=?").run(leadId);
    const t = now.toISOString();
    db()
      .prepare(
        "INSERT INTO contacts(id,lead_id,name,role,email,phone,best_channel,timezone,is_primary,note,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run(id, leadId, c.name, c.role, c.email, c.phone, c.bestChannel, c.timezone, +primary, c.note, t, t);
    record(leadId, "contact", "Contact added · " + c.name + (c.role ? " (" + c.role + ")" : ""), t);
  });
  return id;
}

export function updateContact(leadId: string, id: string, input: unknown, now = new Date()) {
  const before = mustOwn(leadId, id);
  const c = contactInput.parse(input);
  transaction(() => {
    if (c.primary && !before.is_primary) db().prepare("UPDATE contacts SET is_primary=0 WHERE lead_id=?").run(leadId);
    // the only primary contact stays primary
    const primary = c.primary || (before.is_primary === 1 && !c.primary && !otherPrimary(leadId, id));
    db()
      .prepare(
        "UPDATE contacts SET name=?,role=?,email=?,phone=?,best_channel=?,timezone=?,is_primary=?,note=?,updated_at=? WHERE id=? AND lead_id=?",
      )
      .run(c.name, c.role, c.email, c.phone, c.bestChannel, c.timezone, +primary, c.note, now.toISOString(), id, leadId);
    record(leadId, "contact", "Contact updated · " + c.name, now.toISOString());
  });
}
const otherPrimary = (leadId: string, id: string) =>
  !!db().prepare("SELECT 1 FROM contacts WHERE lead_id=? AND is_primary=1 AND id!=?").get(leadId, id);

export function deleteContact(leadId: string, id: string) {
  const c = mustOwn(leadId, id);
  transaction(() => {
    db().prepare("DELETE FROM contacts WHERE id=? AND lead_id=?").run(id, leadId);
    // interactions and tasks keep their history but no longer point at the removed person
    db().prepare("UPDATE interactions SET contact_id=NULL WHERE contact_id=?").run(id);
    db().prepare("UPDATE tasks SET contact_id=NULL WHERE contact_id=?").run(id);
    if (c.is_primary) {
      const next = db().prepare("SELECT id FROM contacts WHERE lead_id=? ORDER BY created_at,rowid LIMIT 1").get(leadId) as
        | { id: string }
        | undefined;
      if (next) db().prepare("UPDATE contacts SET is_primary=1 WHERE id=?").run(next.id);
    }
    record(leadId, "contact", "Contact removed · " + c.name);
  });
}

/** Local wall-clock time for a contact, e.g. "14:05", or "" without a time zone. */
export function localTime(zone: string, now = new Date()) {
  if (!zone || !validZone(zone)) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
}

/** `tel:` link for a phone number, or null when it has fewer than 7 digits. Only digits and a leading + survive. */
export function telHref(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return "tel:" + (phone.trim().startsWith("+") || phone.trim().startsWith("00") ? "+" + digits.replace(/^00/, "") : digits);
}
