/** Owner notifications (P12). Titles are fixed words: they never carry lead names or contact details. */
export const TYPES = ["pitch_opened", "reply_logged", "follow_up_due", "send_failed", "cap_reached", "digest"] as const;
export type NotifyType = (typeof TYPES)[number];
export const CHANNELS = ["app", "email", "telegram", "browser"] as const;
export type NotifyChannel = (typeof CHANNELS)[number];
/** Channels that leave the app (the in-app centre is always a record). */
export const EXTERNAL = ["email", "telegram", "browser"] as const;

export const TITLES: Record<NotifyType, string> = {
  pitch_opened: "Pitch opened",
  reply_logged: "Reply received",
  follow_up_due: "Follow-up due",
  send_failed: "Send failed",
  cap_reached: "Daily cap reached",
  digest: "Daily digest",
};
export const LABELS: Record<NotifyType, { label: string; hint: string }> = {
  pitch_opened: { label: "Pitch opened", hint: "A prospect opened a pitch link (counts opens, not unique people)" },
  reply_logged: { label: "Reply logged", hint: "A reply arrived or was logged" },
  follow_up_due: { label: "Follow-up due", hint: "A lead's follow-up date is today or overdue" },
  send_failed: { label: "Send failed", hint: "A message could not be sent" },
  cap_reached: { label: "Cap reached", hint: "The daily send cap was reached" },
  digest: { label: "Daily digest", hint: "Sends, follow-ups, hot leads and tasks" },
};

const EMAIL = /[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}/gi;
const PHONE = /(?:\+|00)?\d[\d\s().-]{6,}\d/g;
const LINK_TOKEN = /\/(?:p|u)\/[a-f0-9]{16,}[^\s]*/gi;
const URL = /https?:\/\/\S+/gi;
/** Removes anything that could identify or reach a person from text that may leave the app. */
export function scrub(text: string, max = 300) {
  return text
    .replace(LINK_TOKEN, "[link hidden]")
    .replace(URL, "[link hidden]")
    .replace(EMAIL, "[email hidden]")
    .replace(PHONE, "[number hidden]")
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
export type Alert = {
  id: string;
  type: NotifyType;
  title: string;
  body: string;
  leadId: string | null;
  link: string;
};
