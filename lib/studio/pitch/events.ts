import { createHash } from "node:crypto";
import { db } from "../store";
import { record } from "../api/workspace";

export const SECTIONS = ["intro", "findings", "compare", "video", "proposal"] as const;
export type Section = (typeof SECTIONS)[number];

/** Opens of the same link by the same browser fingerprint inside this window count once. */
export const DEDUPE_MS = 60_000;
/** At most one owner alert per link in this window, so a prospect refreshing does not flood the owner. */
export const ALERT_MS = 10 * 60_000;
const MAX_EVENTS_PER_TOKEN = 3000;

/**
 * Not an identity. A daily-salted hash of address and browser agent, used only to ignore refreshes and to
 * keep section and time events together. It is never shown and counts are never "unique people".
 */
export function visitorKey(token: string, ip: string, ua: string, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  return createHash("sha256")
    .update(`${token}|${day}|${ip}|${ua}`)
    .digest("hex")
    .slice(0, 16);
}
export function clientAddress(req: Request) {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("x-real-ip") ||
    "local"
  );
}

const iso = (n: number) => new Date(n).toISOString();
const total = (token: string) =>
  (db().prepare("SELECT COUNT(*) n FROM pitch_events WHERE token=?").get(token) as { n: number }).n;

export type OpenResult = "counted" | "duplicate" | "ignored";
/** Records a page open of the pitch page. The caller has already ruled out bots and links without tracking. */
export function recordOpen(
  lead: { id: string; profile: { name: string } },
  token: string,
  visitor: string,
  now = Date.now(),
): OpenResult {
  const d = db();
  const last = d
    .prepare(
      "SELECT ts FROM pitch_events WHERE token=? AND kind='open' AND visitor=? ORDER BY id DESC LIMIT 1",
    )
    .get(token, visitor) as { ts: string } | undefined;
  if (last && now - Date.parse(last.ts) < DEDUPE_MS) return "duplicate";
  if (total(token) >= MAX_EVENTS_PER_TOKEN) return "ignored";
  const prior = (
    d.prepare("SELECT COUNT(*) n FROM pitch_events WHERE token=? AND kind='open'").get(token) as { n: number }
  ).n;
  d.prepare("INSERT INTO pitch_events(lead_id,token,ts,kind,visitor) VALUES(?,?,?,'open',?)").run(
    lead.id,
    token,
    iso(now),
    visitor,
  );
  const lastAlert = d
    .prepare("SELECT ts FROM pitch_alerts WHERE lead_id=? ORDER BY id DESC LIMIT 1")
    .get(lead.id) as { ts: string } | undefined;
  if (!prior || !lastAlert || now - Date.parse(lastAlert.ts) >= ALERT_MS) {
    const text = prior
      ? `Pitch link opened again (open ${prior + 1}; counts are page opens, not unique people)`
      : "Pitch link opened for the first time (counts are page opens, not unique people)";
    d.prepare("INSERT INTO pitch_alerts(lead_id,ts,kind,text) VALUES(?,?,?,?)").run(
      lead.id,
      iso(now),
      prior ? "repeat" : "first",
      text,
    );
    record(lead.id, "pitch", text, iso(now));
  }
  return "counted";
}

/** Section views and visible time sent by the page's own script. Values are clamped; unknown sections dropped. */
export function recordBeacon(
  lead: { id: string },
  token: string,
  visitor: string,
  input: { kind?: unknown; section?: unknown; ms?: unknown },
  now = Date.now(),
): boolean {
  const d = db();
  if (total(token) >= MAX_EVENTS_PER_TOKEN) return false;
  const opened = d
    .prepare("SELECT 1 FROM pitch_events WHERE token=? AND kind='open' AND visitor=? LIMIT 1")
    .get(token, visitor);
  if (!opened) return false;
  if (input.kind === "section") {
    const s = String(input.section);
    if (!(SECTIONS as readonly string[]).includes(s)) return false;
    const seen = d
      .prepare("SELECT 1 FROM pitch_events WHERE token=? AND kind='section' AND visitor=? AND section=?")
      .get(token, visitor, s);
    if (seen) return false;
    d.prepare("INSERT INTO pitch_events(lead_id,token,ts,kind,section,visitor) VALUES(?,?,?,'section',?,?)").run(
      lead.id,
      token,
      iso(now),
      s,
      visitor,
    );
    return true;
  }
  if (input.kind === "time") {
    const ms = Math.round(Number(input.ms));
    if (!Number.isFinite(ms) || ms < 1000) return false;
    d.prepare("INSERT INTO pitch_events(lead_id,token,ts,kind,value,visitor) VALUES(?,?,?,'time',?,?)").run(
      lead.id,
      token,
      iso(now),
      Math.min(ms, 3600_000),
      visitor,
    );
    return true;
  }
  return false;
}

export type PitchSummary = {
  opens: number;
  repeatOpens: number;
  firstOpen: string;
  lastOpen: string;
  sections: { section: string; views: number }[];
  /** Visible seconds per browser, averaged over browsers that stayed at least a second. */
  avgSeconds: number;
  label: string;
  unread: number;
};
export function summary(leadId: string, token: string): PitchSummary {
  const d = db();
  const opens = d
    .prepare("SELECT ts FROM pitch_events WHERE lead_id=? AND token=? AND kind='open' ORDER BY id")
    .all(leadId, token) as { ts: string }[];
  const sections = d
    .prepare(
      "SELECT section,COUNT(*) views FROM pitch_events WHERE lead_id=? AND token=? AND kind='section' GROUP BY section",
    )
    .all(leadId, token) as { section: string; views: number }[];
  const t = d
    .prepare("SELECT SUM(value)*1.0/COUNT(DISTINCT visitor) a FROM pitch_events WHERE lead_id=? AND token=? AND kind='time'")
    .get(leadId, token) as { a: number | null };
  const unread = (
    d.prepare("SELECT COUNT(*) n FROM pitch_alerts WHERE lead_id=? AND read_at IS NULL").get(leadId) as { n: number }
  ).n;
  return {
    opens: opens.length,
    repeatOpens: Math.max(0, opens.length - 1),
    firstOpen: opens[0]?.ts ?? "",
    lastOpen: opens.at(-1)?.ts ?? "",
    sections: SECTIONS.map((s) => ({ section: s, views: sections.find((x) => x.section === s)?.views ?? 0 })),
    avgSeconds: Math.round((t.a ?? 0) / 1000),
    label: "Page opens, not unique people. Prospects who forward the link, share a device or block scripts are miscounted.",
    unread,
  };
}
export function alerts(leadId: string, limit = 20) {
  return db()
    .prepare("SELECT id,ts,kind,text,read_at FROM pitch_alerts WHERE lead_id=? ORDER BY id DESC LIMIT ?")
    .all(leadId, limit) as { id: number; ts: string; kind: string; text: string; read_at: string | null }[];
}
export function markAlertsRead(leadId: string) {
  db().prepare("UPDATE pitch_alerts SET read_at=? WHERE lead_id=? AND read_at IS NULL").run(iso(Date.now()), leadId);
}
