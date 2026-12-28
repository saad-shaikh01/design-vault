import { z } from "zod";
import { dupKeys, hostOf, profile, stages, type Lead, type Profile } from "../model";
import { db, get, remove, save, transaction } from "../store";

export type Group = {
  id: string;
  leads: { id: string; name: string; city: string; industry: string; email: string; phone: string; website: string; stage: string; created: string; sent: number }[];
  reasons: string[];
};
const reasonText: Record<string, string> = {
  p: "same Google place",
  t: "same phone number",
  e: "same email",
  h: "same website",
  n: "same name and city",
};
const pairKey = (a: string, b: string) => (a < b ? a + "|" + b : b + "|" + a);

/**
 * Groups of leads that `duplicate()` would call the same business. Union-find over hash keys, so 10,000
 * leads cost one pass instead of 50 million pairwise comparisons. Dismissed pairs are left alone.
 */
export function findDuplicateGroups(page = 1, size = 20) {
  const d = db();
  const rows = d
    .prepare(
      `SELECT id,json_extract(body,'$.profile') p,json_extract(body,'$.stage') stage,json_extract(body,'$.created') created,json_extract(body,'$.sent') sent FROM leads`,
    )
    .all() as { id: string; p: string; stage: string; created: string; sent: number }[];
  const dismissed = new Set((d.prepare("SELECT pair FROM duplicates_dismissed").all() as { pair: string }[]).map((r) => r.pair));
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    while (parent.get(x) !== r) {
      const n = parent.get(x)!;
      parent.set(x, r);
      x = n;
    }
    return r;
  };
  const byId = new Map<string, { row: (typeof rows)[number]; p: Profile }>();
  const owner = new Map<string, string>();
  const why = new Map<string, Set<string>>();
  for (const row of rows) {
    const p = JSON.parse(row.p) as Profile;
    byId.set(row.id, { row, p });
    parent.set(row.id, row.id);
  }
  for (const [id, { p }] of byId)
    for (const key of dupKeys(p)) {
      const first = owner.get(key);
      if (!first) owner.set(key, id);
      else if (!dismissed.has(pairKey(first, id))) {
        parent.set(find(id), find(first));
        const set = why.get(first) ?? why.set(first, new Set()).get(first)!;
        set.add(reasonText[key[0]]);
      }
    }
  const groups = new Map<string, string[]>();
  for (const id of byId.keys()) {
    const r = find(id);
    (groups.get(r) ?? groups.set(r, []).get(r)!).push(id);
  }
  const all = [...groups.values()].filter((g) => g.length > 1).sort((a, b) => b.length - a.length || (a[0] < b[0] ? -1 : 1));
  const slice = all.slice((page - 1) * size, page * size).map((ids): Group => {
    const reasons = new Set<string>();
    for (const id of ids) why.get(id)?.forEach((r) => reasons.add(r));
    return {
      id: ids.slice().sort().join("|"),
      reasons: [...reasons],
      leads: ids
        .map((id) => byId.get(id)!)
        .sort((a, b) => (a.row.created < b.row.created ? -1 : 1))
        .map(({ row, p }) => ({
          id: row.id,
          name: p.name,
          city: p.city,
          industry: p.industry,
          email: p.email,
          phone: p.phone,
          website: p.website,
          stage: row.stage,
          created: row.created,
          sent: row.sent || 0,
        })),
    };
  });
  return { groups: slice, total: all.length, page, size };
}

export function dismissGroup(ids: string[]) {
  const ins = db().prepare("INSERT OR IGNORE INTO duplicates_dismissed(pair,created_at) VALUES(?,?)");
  const now = new Date().toISOString();
  transaction(() => {
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) ins.run(pairKey(ids[i], ids[j]), now);
  });
}

const fields = ["name", "industry", "city", "contact", "email", "phone", "website", "services", "hours", "about", "social"] as const;
export const mergeInput = z.object({
  keep: z.uuid(),
  drop: z.uuid(),
  /** which lead each field comes from; anything not listed prefers the kept lead and falls back to the other */
  pick: z.partialRecord(z.enum(fields), z.enum(["keep", "drop"])).default({}),
});

const rank = (s: string) => (s === "Lost" ? -1 : stages.indexOf(s as (typeof stages)[number]));
/** Everything the two leads know, in one lead. Pure; the database re-pointing happens in `mergeLeads`. */
export function mergeLead(keep: Lead, drop: Lead, pick: Partial<Record<(typeof fields)[number], "keep" | "drop">> = {}): Lead {
  const k = keep.profile,
    o = drop.profile;
  const out: Record<string, unknown> = { ...k };
  for (const f of fields) {
    const want = pick[f] ?? "keep";
    const a = want === "keep" ? k[f] : o[f],
      b = want === "keep" ? o[f] : k[f];
    out[f] = a || b || "";
  }
  for (const f of ["placeId", "source"] as const) out[f] = k[f] || o[f];
  out.rating = Math.max(k.rating, o.rating);
  out.reviews = Math.max(k.reviews, o.reviews);
  const merged = profile.parse({ ...out, state: k.state !== "Unknown" ? k.state : o.state });
  const seen = new Set<string>();
  const events = [...keep.events, ...drop.events]
    .filter((e) => {
      const key = e.date + "|" + e.text;
      return !seen.has(key) && !!seen.add(key);
    })
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  const lead: Lead = {
    ...keep,
    profile: merged,
    events,
    tags: [...new Set([...(keep.tags ?? []), ...(drop.tags ?? [])])],
    files: [...keep.files, ...drop.files.filter((f) => !keep.files.some((x) => x.id === f.id))],
    sent: keep.sent + drop.sent,
    blocked: keep.blocked || drop.blocked,
    stage: rank(drop.stage) > rank(keep.stage) ? drop.stage : keep.stage,
    follow: [keep.follow, drop.follow].filter(Boolean).sort()[0] ?? "",
    audit: keep.audit ?? drop.audit,
    demo: keep.demo ?? drop.demo,
    share: keep.share ?? drop.share,
    art: keep.art ?? drop.art,
    paid: keep.paid || drop.paid || undefined,
    optIn: keep.optIn ?? drop.optIn,
    enrichment: keep.enrichment ?? drop.enrichment,
    channel: keep.channel ?? drop.channel,
  };
  // pitch opens are counters keyed by the share token; they stay with whichever share survives
  if (!lead.share) delete lead.share;
  return lead;
}

/**
 * Merges `drop` into `keep` in one transaction: profile (per-field choice), timeline, tags, files, messages,
 * activity, tasks, sequences, bounces and unsubscribe token move to `keep`; `drop` is deleted.
 * send_log is append-only, so old rows stay under the dropped id and remain readable there.
 */
export function mergeLeads(input: unknown, now = new Date()) {
  const { keep: keepId, drop: dropId, pick } = mergeInput.parse(input);
  if (keepId === dropId) throw Error("Choose two different leads");
  return transaction(() => {
    const d = db();
    const keep = get(keepId),
      drop = get(dropId);
    const lead = mergeLead(keep, drop, pick);
    lead.events.unshift({ date: now.toISOString(), text: `Merged with duplicate “${drop.profile.name}” (${drop.id.slice(0, 8)})` });
    // messages: a queued message of the dropped lead would reach the same business twice, so it is cancelled
    d.prepare("UPDATE messages SET status='cancelled' WHERE lead_id=? AND status IN ('draft','approved','scheduled')").run(dropId);
    d.prepare("UPDATE OR IGNORE messages SET lead_id=? WHERE lead_id=?").run(keepId, dropId);
    // rows that clash with the unique (lead, sequence, step) index keep their history without the sequence link
    d.prepare("UPDATE messages SET lead_id=?,sequence_id=NULL,step=NULL WHERE lead_id=?").run(keepId, dropId);
    d.prepare("UPDATE activity SET lead_id=? WHERE lead_id=?").run(keepId, dropId);
    d.prepare("UPDATE tasks SET lead_id=? WHERE lead_id=?").run(keepId, dropId);
    d.prepare("UPDATE bounces SET lead_id=? WHERE lead_id=?").run(keepId, dropId);
    d.prepare("UPDATE OR IGNORE lead_sequences SET lead_id=? WHERE lead_id=?").run(keepId, dropId);
    d.prepare("DELETE FROM lead_sequences WHERE lead_id=?").run(dropId);
    d.prepare("UPDATE OR IGNORE unsubscribe_tokens SET lead_id=? WHERE lead_id=?").run(keepId, dropId);
    d.prepare("DELETE FROM unsubscribe_tokens WHERE lead_id=?").run(dropId);
    d.prepare("UPDATE assets SET lead=? WHERE lead=?").run(keepId, dropId);
    d.prepare("UPDATE sourcing_candidates SET lead_id=? WHERE lead_id=?").run(keepId, dropId);
    // the dropped lead is removed first: the share token column is unique (its pitch counters go with it)
    remove(drop);
    save(lead);
    return { id: keepId, name: lead.profile.name, host: hostOf(lead.profile.website) };
  });
}
