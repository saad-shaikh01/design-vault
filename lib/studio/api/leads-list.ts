import { z } from "zod";
import { db } from "../store";
import { stages, states } from "../model";

/** Query layer for GET /api/studio/leads. Reads leads_index only (never decodes leads.body). */
export const sizes = [25, 50, 100] as const;
export const sorts = ["score", "name", "activity", "next", "created"] as const;
export const channelStates = [
  "never",
  "drafted",
  "scheduled",
  "sent",
  "replied",
] as const;
export const dues = ["overdue", "today", "week"] as const;

const list = (max = 30) => z.array(z.string().trim().min(1).max(120)).max(max);
const oneOf = <T extends readonly [string, ...string[]]>(v: T) =>
  z.array(z.enum(v)).max(v.length);
const flag = z.enum(["1", "0"]).optional();

export const filters = z.object({
  q: z.string().trim().max(120).default(""),
  stage: oneOf(stages).default([]),
  website: oneOf(states).default([]),
  industry: list().default([]),
  city: list().default([]),
  source: list().default([]),
  tag: list().default([]),
  min: z.number().int().min(0).max(100).optional(),
  max: z.number().int().min(0).max(100).optional(),
  email: flag,
  phone: flag,
  channel: oneOf(channelStates).default([]),
  due: oneOf(dues).default([]),
  suppressed: flag,
  /** custom field filters, `fieldId:value` (P16); several are ANDed */
  field: list(10).default([]),
});
export type Filters = z.infer<typeof filters>;
export const query = filters.extend({
  page: z.number().int().min(1).max(100000).default(1),
  size: z.union([z.literal(25), z.literal(50), z.literal(100)]).default(25),
  sort: z.enum(sorts).default("created"),
  dir: z.enum(["asc", "desc"]).default("desc"),
});
export type Query = z.infer<typeof query>;

const csvList = (v: string | null) =>
  v
    ? v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
/** Parses URL search params (`?stage=New,Qualified&sort=score:desc`) into a validated Query. */
export function parseQuery(q: URLSearchParams): Query {
  const num = (k: string) =>
    q.has(k) && q.get(k) !== "" ? Number(q.get(k)) : undefined;
  const [sort, dir] = (q.get("sort") || "").split(":");
  return query.parse({
    q: q.get("q") ?? "",
    stage: csvList(q.get("stage")),
    website: csvList(q.get("website")),
    industry: csvList(q.get("industry")),
    city: csvList(q.get("city")),
    source: csvList(q.get("source")),
    tag: csvList(q.get("tag")),
    min: num("min"),
    max: num("max"),
    email: q.get("email") ?? undefined,
    phone: q.get("phone") ?? undefined,
    channel: csvList(q.get("channel")),
    due: csvList(q.get("due")),
    suppressed: q.get("suppressed") ?? undefined,
    field: csvList(q.get("field")),
    page: num("page") ?? 1,
    size: num("size") ?? 25,
    sort: sort || undefined,
    dir: dir || undefined,
  });
}

const day = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

type Clause = { sql: string; args: (string | number)[] };
const marks = (n: number) => Array(n).fill("?").join(",");
const ftsToken = (t: string) => '"' + t.replaceAll('"', '""') + '"*';
const like = (t: string) => "%" + t.replace(/[\\%_]/g, "\\$&") + "%";

/** Builds one clause per active filter, keyed so a facet can leave out its own. */
function clauses(f: Filters, now: Date): Record<string, Clause> {
  const c: Record<string, Clause> = {};
  const inList = (key: string, col: string, v: readonly string[]) => {
    if (v.length)
      c[key] = { sql: `${col} IN (${marks(v.length)})`, args: [...v] };
  };
  const tokens = f.q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
  if (tokens.length) {
    // email and phone are not in the FTS table; only tokens that look like one (digit, @, +, .)
    // also scan those columns, so plain words stay on the fast FTS path
    const contact = (t: string) => /[\d@+.]/.test(t);
    c.q = {
      sql: tokens
        .map((t) =>
          contact(t)
            ? "(id IN (SELECT id FROM leads_fts WHERE leads_fts MATCH ?) OR email LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\')"
            : "id IN (SELECT id FROM leads_fts WHERE leads_fts MATCH ?)",
        )
        .join(" AND "),
      args: tokens.flatMap((t) =>
        contact(t) ? [ftsToken(t), like(t), like(t)] : [ftsToken(t)],
      ),
    };
  }
  inList("stage", "stage", f.stage);
  inList("website", "state", f.website);
  inList("industry", "industry", f.industry);
  inList("city", "city", f.city);
  inList("source", "source", f.source);
  if (f.tag.length)
    c.tag = {
      sql: f.tag
        .map(() => "(',' || tags || ',') LIKE ? ESCAPE '\\'")
        .join(" OR "),
      args: f.tag.map((t) => like("," + t + ",")),
    };
  if (f.min !== undefined) c.min = { sql: "score >= ?", args: [f.min] };
  if (f.max !== undefined) c.max = { sql: "score <= ?", args: [f.max] };
  if (f.email) c.email = { sql: "has_email = ?", args: [+f.email] };
  if (f.phone) c.phone = { sql: "has_phone = ?", args: [+f.phone] };
  if (f.suppressed)
    c.suppressed = { sql: "suppressed = ?", args: [+f.suppressed] };
  f.field.forEach((spec, i) => {
    const at = spec.indexOf(":");
    if (at < 1) return;
    // an indexed sub-select on field_values, present only when the filter is used
    c["field" + i] = {
      sql: "id IN (SELECT lead_id FROM field_values WHERE field_id = ? AND value = ? COLLATE NOCASE)",
      args: [spec.slice(0, at), spec.slice(at + 1)],
    };
  });
  if (f.channel.length) {
    const parts = f.channel.map((s) =>
      s === "never"
        ? "NOT EXISTS (SELECT 1 FROM messages m WHERE m.lead_id = leads_index.id)"
        : "EXISTS (SELECT 1 FROM messages m WHERE m.lead_id = leads_index.id AND m.status = ?)",
    );
    c.channel = {
      sql: "(" + parts.join(" OR ") + ")",
      args: f.channel
        .filter((s) => s !== "never")
        .map(
          (s) =>
            ({
              drafted: "draft",
              scheduled: "scheduled",
              sent: "sent",
              replied: "replied",
            })[s] as string,
        ),
    };
  }
  if (f.due.length) {
    const t = iso(now.getTime());
    const parts = f.due.map((d) =>
      d === "overdue"
        ? "(next_action_at != '' AND next_action_at < ?)"
        : d === "today"
          ? "(next_action_at != '' AND next_action_at LIKE ?)"
          : "(next_action_at != '' AND next_action_at >= ? AND next_action_at < ?)",
    );
    c.due = {
      sql: "(" + parts.join(" OR ") + ")",
      args: f.due.flatMap((d) =>
        d === "overdue"
          ? [t]
          : d === "today"
            ? [t + "%"]
            : [t, iso(now.getTime() + 8 * day)],
      ),
    };
  }
  return c;
}
const where = (c: Record<string, Clause>, skip?: string) => {
  const used = Object.entries(c)
    .filter(([k]) => k !== skip)
    .map(([, v]) => v);
  return {
    sql: used.length ? " WHERE " + used.map((u) => u.sql).join(" AND ") : "",
    args: used.flatMap((u) => u.args),
  };
};

const orderBy = (sort: Query["sort"], dir: Query["dir"]) => {
  const d = dir === "asc" ? "ASC" : "DESC";
  // the id tie-break follows the sort direction so indexes on (column, id) serve both directions
  const col = {
    score: `score ${d}`,
    name: `name COLLATE NOCASE ${d}`,
    activity: `last_activity ${d}`,
    // empty next actions always sink to the bottom
    next: `(next_action_at = '') ASC, next_action_at ${d}`,
    created: `created ${d}`,
  }[sort];
  return `${col}, id ${d}`;
};

export const columns =
  "id,name,industry,city,stage,state,score,source,email,phone,tags,last_activity,next_action_at,suppressed,created";
export type Row = {
  id: string;
  name: string;
  industry: string;
  city: string;
  stage: string;
  state: string;
  score: number;
  source: string;
  email: string;
  phone: string;
  tags: string;
  last_activity: string;
  next_action_at: string;
  suppressed: number;
  created: string;
};
const facetColumns = {
  stage: "stage",
  website: "state",
  industry: "industry",
  city: "city",
  source: "source",
} as const;

const facetKeys = Object.keys(facetColumns) as (keyof typeof facetColumns)[];

export function listLeads(qy: Query, now = new Date()) {
  const d = db();
  const c = clauses(qy, now);
  const w = where(c);
  // One grouped pass over the rows that satisfy every non-facet filter yields the total and all
  // facet counts. A row counts toward a facet when it passes all other facet filters, so
  // options stay selectable (facet counts ignore their own filter).
  const base = Object.fromEntries(
    Object.entries(c).filter(([k]) => !(k in facetColumns)),
  );
  const bw = where(base);
  const chosen = {
    stage: new Set<string>(qy.stage),
    website: new Set<string>(qy.website),
    industry: new Set(qy.industry),
    city: new Set(qy.city),
    source: new Set(qy.source),
  };
  const counts = Object.fromEntries(
    facetKeys.map((k) => [k, new Map<string, number>()]),
  );
  let total = 0;
  const scan = d
    .prepare(
      `SELECT stage,state,industry,city,source,count(*) n FROM leads_index${bw.sql} GROUP BY stage,state,industry,city,source`,
    )
    .all(...bw.args) as unknown as Record<string, string | number>[];
  for (const row of scan) {
    const miss: string[] = [];
    for (const k of facetKeys)
      if (chosen[k].size && !chosen[k].has(row[facetColumns[k]] as string))
        miss.push(k);
    const n = row.n as number;
    if (miss.length === 0) total += n;
    if (miss.length > 1) continue;
    for (const k of facetKeys) {
      if (miss.length && miss[0] !== k) continue;
      const v = row[facetColumns[k]] as string;
      if (v !== "") counts[k].set(v, (counts[k].get(v) ?? 0) + n);
    }
  }
  const pages = Math.max(1, Math.ceil(total / qy.size));
  const page = Math.min(qy.page, pages);
  const items = d
    .prepare(
      `SELECT ${columns} FROM leads_index${w.sql} ORDER BY ${orderBy(qy.sort, qy.dir)} LIMIT ? OFFSET ?`,
    )
    .all(...w.args, qy.size, (page - 1) * qy.size) as Row[];
  const facets: Record<string, { value: string; count: number }[]> = {};
  for (const k of facetKeys)
    facets[k] = [...counts[k]]
      .map(([value, count]) => ({ value, count }))
      .sort((x, y) => y.count - x.count || x.value.localeCompare(y.value))
      .slice(0, 60);
  return { items, total, page, pages, size: qy.size, facets };
}

/**
 * Board view: every stage column with its total and the first `perStage` leads under the
 * current filters. A stage filter narrows the columns that show cards.
 */
export function boardLeads(qy: Query, perStage = 20, now = new Date()) {
  const d = db();
  const w = where(clauses(qy, now));
  const counts = new Map(
    (
      d
        .prepare(
          `SELECT stage,count(*) n FROM leads_index${w.sql} GROUP BY stage`,
        )
        .all(...w.args) as { stage: string; n: number }[]
    ).map((r) => [r.stage, r.n]),
  );
  const join = w.sql ? w.sql + " AND stage = ?" : " WHERE stage = ?";
  const list = d.prepare(
    `SELECT ${columns} FROM leads_index${join} ORDER BY ${orderBy(qy.sort, qy.dir)} LIMIT ?`,
  );
  const cols = stages.map((stage) => ({
    stage,
    total: counts.get(stage) ?? 0,
    items: (counts.get(stage)
      ? list.all(...w.args, stage, perStage)
      : []) as Row[],
  }));
  return { columns: cols, total: [...counts.values()].reduce((a, b) => a + b, 0) };
}

/** Ids of every lead matching the filter (for "select all matching"). Capped for safety. */
export function matchingIds(qy: Query, cap = 10000, now = new Date()) {
  const w = where(clauses(qy, now));
  return (
    db()
      .prepare(
        `SELECT id FROM leads_index${w.sql} ORDER BY ${orderBy(qy.sort, qy.dir)} LIMIT ?`,
      )
      .all(...w.args, cap) as { id: string }[]
  ).map((r) => r.id);
}

const safe = (v: string | number) => {
  const s = String(v);
  const guarded = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return /[",\n\r]/.test(guarded)
    ? '"' + guarded.replaceAll('"', '""') + '"'
    : guarded;
};
/** CSV of the matching leads, or of just `ids`. Cells that look like formulas are neutralised. */
export function exportCsv(qy: Query, ids?: string[], now = new Date()) {
  const w = where(clauses(qy, now));
  let rows = db()
    .prepare(
      `SELECT ${columns} FROM leads_index${w.sql} ORDER BY ${orderBy(qy.sort, qy.dir)} LIMIT 10000`,
    )
    .all(...w.args) as Row[];
  if (ids) {
    const keep = new Set(ids);
    rows = rows.filter((r) => keep.has(r.id));
  }
  const head = [
    "name",
    "industry",
    "city",
    "stage",
    "website",
    "score",
    "source",
    "email",
    "phone",
    "tags",
    "last_activity",
    "next_action_at",
    "suppressed",
    "created",
  ];
  const body = rows.map((r) =>
    [
      r.name,
      r.industry,
      r.city,
      r.stage,
      r.state,
      r.score,
      r.source,
      r.email,
      r.phone,
      r.tags,
      r.last_activity,
      r.next_action_at,
      r.suppressed ? "yes" : "no",
      r.created,
    ]
      .map(safe)
      .join(","),
  );
  return [head.join(","), ...body].join("\r\n") + "\r\n";
}

/** Distinct tags and options for filter menus that are not facet-counted. */
export function tagOptions() {
  const set = new Set<string>();
  for (const r of db()
    .prepare("SELECT DISTINCT tags FROM leads_index WHERE tags != ''")
    .all() as { tags: string }[])
    for (const t of r.tags.split(",")) if (t) set.add(t);
  return [...set].sort();
}

export const view = z.object({
  name: z.string().trim().min(1).max(60),
  query: z.string().max(800),
});
export const defaultViews = [
  {
    id: "hot",
    name: "Hot, not contacted",
    query: "min=70&channel=never",
    builtin: true,
  },
  {
    id: "due",
    name: "Follow-ups due",
    query: "due=overdue,today",
    builtin: true,
  },
  { id: "replied", name: "Replied", query: "channel=replied", builtin: true },
];
export function savedViews() {
  return [
    ...defaultViews,
    ...(
      db()
        .prepare("SELECT id,name,query FROM saved_views ORDER BY rowid")
        .all() as {
        id: string;
        name: string;
        query: string;
      }[]
    ).map((v) => ({ ...v, builtin: false })),
  ];
}
