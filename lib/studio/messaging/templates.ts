import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "../store";
import { assertKnown, render, SAMPLE, usedVariables, VARIABLES } from "./vars";
import { defaultTemplates, lastNote } from "./defaults";

export type Template = {
  id: string;
  name: string;
  channel: "email" | "whatsapp";
  subject: string;
  body: string;
  kind: "first" | "followup";
  active: number;
  updated_at: string;
};
const cols = "id,name,channel,subject,body,kind,active,updated_at";

export const templateInput = z.object({
  id: z.string().min(1).max(80).optional(),
  name: z.string().trim().min(1, "Give the template a name").max(80),
  channel: z.enum(["email", "whatsapp"]),
  kind: z.enum(["first", "followup"]).default("first"),
  subject: z.string().trim().max(200).default(""),
  body: z.string().trim().min(1, "Write the message").max(5000),
  active: z.union([z.boolean(), z.number()]).transform(Boolean).default(true),
});

/** Throws a readable error when the template uses unknown variables or an email has no subject. */
export function validateTemplate(t: { channel: string; subject: string; body: string }) {
  assertKnown(t.subject, t.body);
  if (t.channel === "email" && !t.subject.trim()) throw Error("An email template needs a subject");
}
export const previewTemplate = (t: { subject: string; body: string }) => {
  assertKnown(t.subject, t.body);
  return { subject: render(t.subject, SAMPLE), body: render(t.body, SAMPLE), used: usedVariables(t.subject, t.body) };
};

export const listTemplates = () =>
  db().prepare(`SELECT ${cols} FROM templates ORDER BY channel, kind, name`).all() as Template[];
export function getTemplate(id: string) {
  const t = db().prepare(`SELECT ${cols} FROM templates WHERE id=?`).get(id) as Template | undefined;
  if (!t) throw Error("Template not found");
  return t;
}
export function saveTemplate(input: unknown, now = new Date()) {
  const t = templateInput.parse(input);
  validateTemplate(t);
  const id = t.id ?? randomUUID();
  if (t.id) getTemplate(t.id);
  db()
    .prepare(
      `INSERT INTO templates(${cols}) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,channel=excluded.channel,subject=excluded.subject,body=excluded.body,kind=excluded.kind,active=excluded.active,updated_at=excluded.updated_at`,
    )
    .run(id, t.name, t.channel, t.subject, t.body, t.kind, +t.active, now.toISOString());
  return getTemplate(id);
}
export function deleteTemplate(id: string) {
  if (id === lastNote.id || defaultTemplates.some((d) => d.id === id)) throw Error("Default templates cannot be deleted. Turn them off instead.");
  if (!db().prepare("DELETE FROM templates WHERE id=?").run(id).changes) throw Error("Template not found");
}
export const variableList = VARIABLES;
