import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "../store";
import { MAX_MINOR, isCurrency } from "./money";
import { billingEvent } from "./events";

export const packageInput = z.object({
  id: z.string().min(1).max(60).optional(),
  kind: z.enum(["package", "addon", "maintenance"]),
  name: z.string().trim().min(1).max(80),
  summary: z.string().trim().max(300).default(""),
  scope: z.string().trim().max(1600).default(""),
  timeline: z.string().trim().max(100).default(""),
  price_minor: z.number().int().min(0).max(MAX_MINOR),
  currency: z.string().trim().toUpperCase().refine(isCurrency, "Unsupported currency"),
  active: z.boolean().default(true),
});
export type Pkg = z.output<typeof packageInput> & { id: string; interval: "" | "month"; position: number };

type Row = Omit<Pkg, "active"> & { active: number };
const out = (r: Row): Pkg => ({ ...r, active: !!r.active });

export function listPackages(includeInactive = true): Pkg[] {
  const rows = db()
    .prepare(`SELECT * FROM billing_packages ${includeInactive ? "" : "WHERE active=1"} ORDER BY position,created_at`)
    .all() as unknown as Row[];
  return rows.map(out);
}
export function getPackage(id: string): Pkg {
  const r = db().prepare("SELECT * FROM billing_packages WHERE id=?").get(id) as Row | undefined;
  if (!r) throw Error("Package not found");
  return out(r);
}
/** Creates or updates a package. Maintenance is always monthly. Edits never change proposals already written (they copy lines). */
export function savePackage(input: unknown, now = new Date()): Pkg {
  const p = packageInput.parse(input);
  const interval = p.kind === "maintenance" ? "month" : "";
  const iso = now.toISOString();
  if (p.id && db().prepare("SELECT 1 FROM billing_packages WHERE id=?").get(p.id)) {
    db()
      .prepare(
        "UPDATE billing_packages SET kind=?,name=?,summary=?,scope=?,timeline=?,price_minor=?,currency=?,interval=?,active=?,updated_at=? WHERE id=?",
      )
      .run(p.kind, p.name, p.summary, p.scope, p.timeline, p.price_minor, p.currency, interval, +p.active, iso, p.id);
    billingEvent("package", p.id, "updated", p.name, now);
    return getPackage(p.id);
  }
  const id = p.id ?? randomUUID();
  const position = (db().prepare("SELECT COALESCE(MAX(position),0)+1 AS n FROM billing_packages").get() as { n: number }).n;
  db()
    .prepare(
      "INSERT INTO billing_packages(id,kind,name,summary,scope,timeline,price_minor,currency,interval,active,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    .run(id, p.kind, p.name, p.summary, p.scope, p.timeline, p.price_minor, p.currency, interval, +p.active, position, iso, iso);
  billingEvent("package", id, "created", p.name, now);
  return getPackage(id);
}
/** Packages are retired, never deleted, so old proposals keep their history. */
export function setPackageActive(id: string, active: boolean) {
  getPackage(id);
  db().prepare("UPDATE billing_packages SET active=?,updated_at=? WHERE id=?").run(+active, new Date().toISOString(), id);
}
