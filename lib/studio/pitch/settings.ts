import { z } from "zod";
import { db } from "../store";
import { link } from "../model";

/** Pitch-wide defaults, stored under studio_settings.pitch. */
export const pitchSettings = z.object({
  /** Calendar link (Cal.com, Calendly, Google Appointment Schedules) used when a pitch has no meeting URL. */
  booking: link,
  demoDays: z.coerce.number().int().min(1).max(90).default(14),
});
export type PitchSettings = z.output<typeof pitchSettings>;
export function readPitchSettings(): PitchSettings {
  const row = db().prepare("SELECT value FROM studio_settings WHERE name='pitch'").get() as { value: string } | undefined;
  try {
    return pitchSettings.parse(row ? JSON.parse(row.value) : {});
  } catch {
    return pitchSettings.parse({});
  }
}
export function savePitchSettings(input: unknown) {
  const v = pitchSettings.parse({ ...readPitchSettings(), ...(input as object) });
  db()
    .prepare("INSERT INTO studio_settings(name,value) VALUES('pitch',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify(v));
  return v;
}
