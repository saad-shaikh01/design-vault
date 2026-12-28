import { z } from "zod";
import { db } from "../store";

/** Inbox state kept next to the other settings. No credentials: those come from the environment only. */
export const inboxSettings = z.object({
  imapEnabled: z.boolean().default(false),
  mailbox: z.string().trim().min(1).max(80).default("INBOX"),
  /** IMAP position: only messages with a higher UID are read. */
  uidValidity: z.number().int().nonnegative().default(0),
  lastUid: z.number().int().nonnegative().default(0),
  lastPollAt: z.string().default(""),
  lastError: z.string().max(300).default(""),
  lastCount: z.number().int().nonnegative().default(0),
});
export type InboxSettings = z.infer<typeof inboxSettings>;

export function getInbox(): InboxSettings {
  const row = db().prepare("SELECT value FROM studio_settings WHERE name='inbox'").get() as { value: string } | undefined;
  let saved: unknown = {};
  try {
    saved = row ? JSON.parse(row.value) : {};
  } catch {
    saved = {};
  }
  const p = inboxSettings.safeParse(saved);
  return p.success ? p.data : inboxSettings.parse({});
}
export function saveInbox(patch: Partial<InboxSettings>) {
  const next = inboxSettings.parse({ ...getInbox(), ...patch });
  db()
    .prepare("INSERT INTO studio_settings(name,value) VALUES('inbox',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify(next));
  return next;
}
