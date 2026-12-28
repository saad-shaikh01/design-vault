import { db } from "../store";
import { getSettings, zoned } from "../messaging/settings";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MIN_SAMPLE = 10;
export type BestTime = {
  basis: "your replies" | "default";
  sample: number;
  day: string;
  window: string;
  note: string;
  buckets: { day: string; count: number }[];
};
const pad = (h: number) => String(h).padStart(2, "0") + ":00";

/**
 * Best time to send from the owner's own history: for every reply, the weekday and hour of the message it answered
 * (latest earlier outbound to the same lead), in the sender's time zone. Below MIN_SAMPLE replies it falls back to a plain default.
 */
export function bestTime(): BestTime {
  const tz = getSettings().timezone;
  const rows = db()
    .prepare(
      `SELECT (SELECT o.sent_at FROM messages o WHERE o.lead_id=r.lead_id AND o.kind!='reply' AND o.sent_at IS NOT NULL
               AND o.sent_at<=COALESCE(r.received_at,r.created_at) ORDER BY o.sent_at DESC LIMIT 1) sent
       FROM messages r WHERE r.kind='reply'`,
    )
    .all() as { sent: string | null }[];
  const dated = rows.flatMap((r) => (r.sent ? [new Date(r.sent)] : [])).filter((d) => !Number.isNaN(+d));
  const weekday = (d: Date) => new Date(zoned(d, tz).date + "T00:00:00Z").getUTCDay();
  const buckets = DAYS.map((day, i) => ({ day, count: dated.filter((d) => weekday(d) === i).length }));
  if (dated.length < MIN_SAMPLE)
    return {
      basis: "default",
      sample: dated.length,
      day: "Tuesday to Thursday",
      window: "10:00–11:30",
      note: `Only ${dated.length} of ${MIN_SAMPLE} replies needed so far, so this is a general rule of thumb (mid-morning, mid-week, in the lead's local time). It will switch to your own results automatically.`,
      buckets,
    };
  const top = [...buckets].sort((a, b) => b.count - a.count)[0];
  const hours = new Map<number, number>();
  for (const d of dated.filter((x) => DAYS[weekday(x)] === top.day)) {
    const h = Math.floor(zoned(d, tz).hour);
    hours.set(h, (hours.get(h) ?? 0) + 1);
  }
  const hour = [...hours.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 10;
  return {
    basis: "your replies",
    sample: dated.length,
    day: top.day,
    window: `${pad(hour)}–${pad(hour + 1)}`,
    note: `From ${dated.length} replies to your own messages (${tz}). More replies make this more reliable.`,
    buckets,
  };
}
