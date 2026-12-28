import { z } from "zod";
import { db } from "../store";
import { provider } from "../ai";

export const TONES = ["formal", "friendly", "short"] as const;
export const LANGUAGES = ["en", "ur", "mixed"] as const;
export type Tone = (typeof TONES)[number];
export type Language = (typeof LANGUAGES)[number];

/** Default is OFF for cloud models and the local (rule-based, no network) engine. */
export const assistSettings = z.object({
  cloudEnabled: z.boolean().default(false),
  provider: provider.default("local"),
  tone: z.enum(TONES).default("friendly"),
  language: z.enum(LANGUAGES).default("en"),
  /** Studio-side limit on cloud/Ollama assist requests per month, on top of the per-service caps. */
  monthlyCalls: z.number().int().min(0).max(5000).default(50),
});
export type AssistSettings = z.output<typeof assistSettings>;

export function getAssist(): AssistSettings {
  const row = db().prepare("SELECT value FROM studio_settings WHERE name='assist'").get() as { value: string } | undefined;
  let saved: unknown = {};
  try {
    saved = row ? JSON.parse(row.value) : {};
  } catch {
    saved = {};
  }
  const parsed = assistSettings.safeParse(saved);
  return parsed.success ? parsed.data : assistSettings.parse({});
}
export function saveAssist(input: unknown) {
  const patch = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const next = assistSettings.parse({ ...getAssist(), ...patch });
  db()
    .prepare("INSERT INTO studio_settings(name,value) VALUES('assist',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify(next));
  return next;
}
