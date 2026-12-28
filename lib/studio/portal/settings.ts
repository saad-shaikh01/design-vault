import { z } from "zod";
import { db } from "../store";

const url = z
  .string()
  .trim()
  .max(500)
  .refine((v) => !v || /^https:\/\/[^\s<>"']+$/i.test(v), "Use a full https:// link")
  .default("");
export const portalSettings = z.object({
  /** How long a new portal link works, in days. */
  linkDays: z.coerce.number().int().min(1).max(365).default(60),
  /** Revision rounds included when the package has no cap of its own. */
  defaultRevisionCap: z.coerce.number().int().min(0).max(20).default(2),
  /** Largest single upload, in megabytes. */
  maxUploadMb: z.coerce.number().int().min(1).max(25).default(10),
  /** Everything a client may upload to one project, in megabytes. */
  maxProjectMb: z.coerce.number().int().min(10).max(1000).default(200),
  /** Where the client leaves a public review (Google, Trustpilot, Facebook). Empty hides the button. */
  reviewUrl: url,
});
export type PortalSettings = z.output<typeof portalSettings>;
const KEY = "portal";
export function getPortalSettings(): PortalSettings {
  const row = db().prepare("SELECT value FROM studio_settings WHERE name=?").get(KEY) as { value: string } | undefined;
  let stored: unknown = {};
  try {
    stored = row ? JSON.parse(row.value) : {};
  } catch {
    stored = {};
  }
  const r = portalSettings.safeParse(stored);
  return r.success ? r.data : portalSettings.parse({});
}
export function savePortalSettings(input: unknown) {
  const s = portalSettings.parse(input);
  db()
    .prepare("INSERT INTO studio_settings(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value")
    .run(KEY, JSON.stringify(s));
  return s;
}
