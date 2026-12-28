import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, get, transaction } from "../store";
import { record } from "./util";

/**
 * Custom fields. Definitions live in field_defs and values in field_values (one narrow row per lead and field),
 * never in leads_index, so the list query stays as fast as before; a field filter adds one indexed sub-select only when used.
 */
export const fieldKinds = ["text", "number", "date", "select"] as const;
export type FieldKind = (typeof fieldKinds)[number];
export type FieldDef = { id: string; name: string; kind: FieldKind; options: string[]; position: number };
export const MAX_FIELDS = 30;
const optionText = z
  .string()
  .trim()
  .min(1)
  .max(60)
  // option values travel in a comma separated filter parameter
  .refine((v) => !v.includes(","), "Options cannot contain commas");

export const fieldInput = z
  .object({
    name: z.string().trim().min(1).max(60),
    kind: z.enum(fieldKinds),
    options: z.array(optionText).max(40).default([]),
  })
  .refine((f) => f.kind !== "select" || f.options.length > 0, "A choice field needs at least one option");

type Row = { id: string; name: string; kind: FieldKind; options: string; position: number };
const decode = (r: Row): FieldDef => ({ ...r, options: JSON.parse(r.options || "[]") as string[] });

export const listFields = () =>
  (db().prepare("SELECT id,name,kind,options,position FROM field_defs ORDER BY position,created_at,rowid").all() as Row[]).map(decode);

export function addField(input: unknown, now = new Date()) {
  const f = fieldInput.parse(input);
  const defs = listFields();
  if (defs.length >= MAX_FIELDS) throw Error(`At most ${MAX_FIELDS} custom fields`);
  if (defs.some((d) => d.name.toLowerCase() === f.name.toLowerCase())) throw Error("A field with that name already exists");
  const id = randomUUID();
  db()
    .prepare("INSERT INTO field_defs(id,name,kind,options,position,created_at) VALUES(?,?,?,?,?,?)")
    .run(id, f.name, f.kind, JSON.stringify(f.kind === "select" ? [...new Set(f.options)] : []), defs.length, now.toISOString());
  return id;
}
export function deleteField(id: string) {
  transaction(() => {
    if (!db().prepare("DELETE FROM field_defs WHERE id=?").run(id).changes) throw Error("Field not found");
    db().prepare("DELETE FROM field_values WHERE field_id=?").run(id);
  });
}

/** Validates a value against the field's type. An empty string clears the value. */
export function checkValue(def: FieldDef, raw: unknown) {
  const v = z.string().max(500).parse(raw ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim();
  if (v === "") return "";
  if (def.kind === "number") {
    if (!Number.isFinite(Number(v))) throw Error(`${def.name} must be a number`);
    return String(Number(v));
  }
  if (def.kind === "date") return z.iso.date().parse(v);
  if (def.kind === "select" && !def.options.includes(v)) throw Error(`${def.name}: choose one of the listed options`);
  return v;
}

export function valuesFor(leadId: string) {
  return Object.fromEntries(
    (db().prepare("SELECT field_id,value FROM field_values WHERE lead_id=?").all(leadId) as { field_id: string; value: string }[]).map((r) => [
      r.field_id,
      r.value,
    ]),
  ) as Record<string, string>;
}

/** Sets several values at once ({fieldId: value}); an empty value removes it. Unknown field ids are rejected. */
export function setValues(leadId: string, values: unknown) {
  get(leadId);
  const input = z.record(z.string().max(80), z.unknown()).parse(values);
  const defs = new Map(listFields().map((d) => [d.id, d]));
  const prior = valuesFor(leadId);
  transaction(() => {
    const changed: string[] = [];
    for (const [id, raw] of Object.entries(input)) {
      const def = defs.get(id);
      if (!def) throw Error("Unknown custom field");
      const v = checkValue(def, raw);
      if ((prior[id] ?? "") === v) continue;
      if (v === "") db().prepare("DELETE FROM field_values WHERE lead_id=? AND field_id=?").run(leadId, id);
      else
        db()
          .prepare("INSERT INTO field_values(lead_id,field_id,value) VALUES(?,?,?) ON CONFLICT(lead_id,field_id) DO UPDATE SET value=excluded.value")
          .run(leadId, id, v);
      changed.push(def.name);
    }
    if (changed.length) record(leadId, "field", "Fields updated · " + changed.join(", "));
  });
}
