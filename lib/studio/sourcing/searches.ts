import { randomUUID } from "node:crypto";
import { z } from "zod";
import { discover } from "../discovery";
import { profile, type Profile } from "../model";
import { db, transaction } from "../store";
import { usage } from "../usage";
import { addCandidates } from "./candidates";

export type SearchQuery = { industry: string; city: string; rating: number; reviews: number; missing: boolean };
/** One discovery source. Real providers cost money; the mock one never leaves the process. */
export type SearchProvider = {
  id: string;
  label: string;
  /** true when a run spends a paid request */
  paid: boolean;
  search(q: SearchQuery): Promise<Profile[]>;
};

export const placesProvider: SearchProvider = {
  id: "places",
  label: "Google Places",
  paid: true,
  async search(q) {
    const rows = await discover(q); // reserves a "places" request against the monthly cap and throws at the cap
    return rows.map(({ address, map, ...p }) => {
      void address;
      void map;
      return profile.parse(p);
    });
  },
};
/** Deterministic fixtures for dev, tests and e2e: no network, no key. */
export const mockProvider: SearchProvider = {
  id: "mock",
  label: "Mock (fixtures)",
  paid: false,
  async search(q) {
    return Array.from({ length: 5 }, (_, i) =>
      profile.parse({
        name: `${q.city} ${q.industry} Sample ${i + 1}`,
        industry: q.industry,
        city: q.city,
        phone: `+4479000${String(10000 + i * 7).padStart(5, "0")}`,
        email: `sample${i + 1}@${q.city.toLowerCase().replace(/[^a-z]/g, "")}-${q.industry.toLowerCase().replace(/[^a-z]/g, "")}.test`,
        website: q.missing || i % 2 ? "" : `https://sample${i + 1}.${q.city.toLowerCase().replace(/[^a-z]/g, "")}.test`,
        rating: 4 + (i % 2) / 2,
        reviews: 40 + i * 25,
        source: "Mock search",
        placeId: `mock-${q.industry}-${q.city}-${i + 1}`.toLowerCase().replace(/\s+/g, "-"),
      }),
    ).filter((p) => p.reviews >= q.reviews && p.rating >= q.rating && (!q.missing || !p.website));
  },
};
let override: SearchProvider | undefined;
/** Tests inject their own transport; pass undefined to restore the default. */
export const setSearchProvider = (p?: SearchProvider) => void (override = p);
export function activeProvider(): SearchProvider {
  if (override) return override;
  return process.env.STUDIO_SOURCING_PROVIDER === "mock" ? mockProvider : placesProvider;
}

const settingsSchema = z.object({
  scheduled: z.boolean().default(true),
  /** automatic runs never spend the last N Places requests of the month */
  reserve: z.number().int().min(0).max(100000).default(100),
});
export type SourcingSettings = z.infer<typeof settingsSchema>;
export function sourcingSettings(): SourcingSettings {
  const r = db().prepare("SELECT value FROM studio_settings WHERE name='sourcing'").get() as { value: string } | undefined;
  try {
    return settingsSchema.parse(r ? JSON.parse(r.value) : {});
  } catch {
    return settingsSchema.parse({});
  }
}
export function saveSourcingSettings(input: unknown) {
  const s = settingsSchema.parse({ ...sourcingSettings(), ...(input as object) });
  db().prepare("INSERT INTO studio_settings(name,value) VALUES('sourcing',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").run(JSON.stringify(s));
  return s;
}

const searchInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(80),
  industry: z.string().trim().min(1).max(80),
  city: z.string().trim().min(1).max(120),
  rating: z.coerce.number().min(0).max(5).default(4),
  reviews: z.coerce.number().int().min(0).max(100000).default(30),
  missing: z.coerce.boolean().default(false),
  intervalDays: z.coerce.number().int().min(1).max(90).default(7),
  active: z.coerce.boolean().default(true),
});
export type SavedSearch = {
  id: string;
  name: string;
  industry: string;
  city: string;
  rating: number;
  reviews: number;
  missing: boolean;
  intervalDays: number;
  active: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastStatus: string;
  runs: { ts: string; found: number; added: number; skipped: number; status: string; detail: string }[];
};
type Row = { id: string; name: string; industry: string; city: string; rating: number; reviews: number; missing: number; interval_days: number; active: number; last_run_at: string | null; next_run_at: string | null; last_status: string };
const view = (r: Row): SavedSearch => ({
  id: r.id,
  name: r.name,
  industry: r.industry,
  city: r.city,
  rating: r.rating,
  reviews: r.reviews,
  missing: !!r.missing,
  intervalDays: r.interval_days,
  active: !!r.active,
  lastRunAt: r.last_run_at,
  nextRunAt: r.next_run_at,
  lastStatus: r.last_status,
  runs: (db().prepare("SELECT ts,found,added,skipped,status,detail FROM search_runs WHERE search_id=? ORDER BY id DESC LIMIT 5").all(r.id) as SavedSearch["runs"]),
});
export const listSearches = () => (db().prepare("SELECT * FROM saved_searches ORDER BY created_at,id").all() as Row[]).map(view);
const getRow = (id: string) => {
  const r = db().prepare("SELECT * FROM saved_searches WHERE id=?").get(id) as Row | undefined;
  if (!r) throw Error("Saved search not found");
  return r;
};
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400_000).toISOString();

export function saveSearch(input: unknown, now = new Date()) {
  const s = searchInput.parse(input);
  const d = db();
  if (s.id) {
    const row = getRow(s.id);
    d.prepare("UPDATE saved_searches SET name=?,industry=?,city=?,rating=?,reviews=?,missing=?,interval_days=?,active=?,next_run_at=? WHERE id=?").run(
      s.name, s.industry, s.city, s.rating, s.reviews, +s.missing, s.intervalDays, +s.active,
      // changing the cadence reschedules from the last run; switching it back on waits a full interval
      s.active ? addDays(row.last_run_at ? new Date(row.last_run_at) : now, s.intervalDays) : row.next_run_at, s.id,
    );
    return s.id;
  }
  const id = randomUUID();
  // a new search waits one interval: nothing is spent until the owner presses Run now or the schedule comes round
  d.prepare("INSERT INTO saved_searches(id,name,industry,city,rating,reviews,missing,interval_days,active,next_run_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(
    id, s.name, s.industry, s.city, s.rating, s.reviews, +s.missing, s.intervalDays, +s.active, addDays(now, s.intervalDays), now.toISOString(),
  );
  return id;
}
export function deleteSearch(id: string) {
  transaction(() => {
    db().prepare("DELETE FROM saved_searches WHERE id=?").run(id);
    db().prepare("DELETE FROM search_runs WHERE search_id=?").run(id);
  });
}

/** What a run costs and how much of the monthly cap is left, for the confirmation dialog. */
export function runCost() {
  const p = activeProvider();
  const u = usage().items.find((i) => i.service === "places");
  return {
    provider: p.id,
    label: p.label,
    paid: p.paid,
    requests: 1,
    remaining: p.paid ? (u?.remaining ?? null) : null,
    cap: p.paid ? (u?.cap ?? null) : null,
    used: u?.attempts ?? 0,
  };
}

export type RunResult = { found: number; added: number; skipped: number; status: "ok" | "failed" | "skipped"; detail: string };
/**
 * Runs one saved search: asks the provider, keeps only new non-duplicate businesses and puts them in the
 * review queue (never straight into the lead list). `auto` runs honour the schedule switch and the reserve.
 */
export async function runSearch(id: string, o: { now?: Date; auto?: boolean; provider?: SearchProvider } = {}): Promise<RunResult> {
  const now = o.now ?? new Date();
  const row = getRow(id);
  const provider = o.provider ?? activeProvider();
  const record = (r: RunResult) => {
    const failed = r.status === "failed";
    db().prepare("INSERT INTO search_runs(search_id,ts,found,added,skipped,status,detail) VALUES(?,?,?,?,?,?,?)").run(id, now.toISOString(), r.found, r.added, r.skipped, r.status, r.detail.slice(0, 300));
    db()
      .prepare("UPDATE saved_searches SET last_run_at=?,next_run_at=?,last_status=? WHERE id=?")
      .run(
        r.status === "skipped" ? row.last_run_at : now.toISOString(),
        // a failure retries tomorrow, not next week, and never in a tight loop
        addDays(now, failed || r.status === "skipped" ? 1 : row.interval_days),
        r.status === "ok" ? `${r.added} new of ${r.found} found` : r.status + ": " + r.detail,
        id,
      );
    return r;
  };
  if (o.auto && provider.paid) {
    const u = usage().items.find((i) => i.service === "places");
    const reserve = sourcingSettings().reserve;
    if (u?.remaining !== null && u?.remaining !== undefined && u.remaining - 1 < reserve)
      return record({ found: 0, added: 0, skipped: 0, status: "skipped", detail: `only ${u.remaining} Places requests left this month; ${reserve} are kept in reserve` });
  }
  try {
    const found = await provider.search({ industry: row.industry, city: row.city, rating: row.rating, reviews: row.reviews, missing: !!row.missing });
    const res = addCandidates(found, { source: "Saved search: " + row.name, searchId: id, now });
    return record({ found: found.length, added: res.added, skipped: res.skipped.length, status: "ok", detail: "" });
  } catch (e) {
    return record({ found: 0, added: 0, skipped: 0, status: "failed", detail: e instanceof Error ? e.message : "search failed" });
  }
}

/** Runs every active search that is due. Safe to call from several processes: a search is claimed before it runs. */
export async function runDue(o: { now?: Date; provider?: SearchProvider; limit?: number } = {}) {
  const now = o.now ?? new Date();
  if (!sourcingSettings().scheduled) return [];
  const due = (db().prepare("SELECT id,interval_days FROM saved_searches WHERE active=1 AND next_run_at IS NOT NULL AND next_run_at<=? ORDER BY next_run_at LIMIT ?").all(now.toISOString(), o.limit ?? 5) as { id: string; interval_days: number }[]);
  const out: { id: string; result: RunResult }[] = [];
  for (const s of due) {
    const claimed = db().prepare("UPDATE saved_searches SET next_run_at=? WHERE id=? AND next_run_at<=?").run(addDays(now, s.interval_days), s.id, now.toISOString()).changes;
    if (!claimed) continue;
    out.push({ id: s.id, result: await runSearch(s.id, { now, auto: true, provider: o.provider }) });
  }
  return out;
}
