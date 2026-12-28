import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { dupKeys, log, setScoreWeights, defaultWeights, type Lead, type Profile } from "./model";
import { migrate } from "./migrate";
import { dropIndex, rebuildIndex, syncIndex } from "./index-sync";
import { leadSaved } from "./platform/webhooks";
import { screener } from "./compliance/tombstone";
let connection: DatabaseSync | undefined;
export function db() {
  if (connection) return connection;
  const dir = process.env.STUDIO_DIR || ".studio";
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, "studio.sqlite");
  const existed = existsSync(file);
  const d = new DatabaseSync(file);
  d.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS studio_settings(name TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS usage_month(
 month TEXT,service TEXT,attempts INTEGER DEFAULT 0,completed INTEGER DEFAULT 0,
 input INTEGER DEFAULT 0,output INTEGER DEFAULT 0,metered INTEGER DEFAULT 0,PRIMARY KEY(month,service));
 CREATE TABLE IF NOT EXISTS leads(id TEXT PRIMARY KEY,rev INTEGER NOT NULL,token TEXT UNIQUE,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY,lead TEXT NOT NULL,data BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS counters(token TEXT PRIMARY KEY, views INTEGER DEFAULT 0,opens INTEGER DEFAULT 0);`);
  migrate(d, file, existed);
  // owner-edited scoring weights (P10); a fresh connection starts from the stored value or the defaults
  try {
    const w = d.prepare("SELECT value FROM studio_settings WHERE name='score_weights'").get() as { value: string } | undefined;
    setScoreWeights(w ? { ...defaultWeights, ...JSON.parse(w.value) } : defaultWeights);
  } catch {
    setScoreWeights(defaultWeights);
  }
  return (connection = d);
}
/** Closes the shared connection (tests and scripts). */
export function closeDb() {
  connection?.close();
  connection = undefined;
}
/** Rebuilds leads_index and leads_fts from leads.body. Returns the lead count. */
export function rebuildLeadIndex() {
  return transaction(() => rebuildIndex(db()));
}
export function transaction<T>(fn: () => T) {
  const conn = db();
  if (conn.isTransaction) return fn();
  conn.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    conn.exec("COMMIT");
    return result;
  } catch (e) {
    conn.exec("ROLLBACK");
    throw e;
  }
}
function decode(row: unknown): Lead {
  if (!row) throw Error("Record unavailable");
  const { body, views, opens } = row as {
    body: string;
    views: number;
    opens: number;
  };
  return { ...JSON.parse(body), views: views || 0, opens: opens || 0 };
}
const query =
  "SELECT body, views, opens FROM leads LEFT JOIN counters USING(token)";
export const all = () =>
  db()
    .prepare(query + " ORDER BY leads.rowid DESC")
    .all()
    .map(decode);
export const get = (id: string) =>
  decode(
    db()
      .prepare(query + " WHERE id=?")
      .get(id),
  );
export function shared(token: string) {
  const l = decode(
    db()
      .prepare(query + " WHERE token=?")
      .get(token),
  );
  if (!l.share || l.share.expires <= Date.now() || l.blocked)
    throw Error("Expired");
  return l as Lead & { share: NonNullable<Lead["share"]> };
}
export function count(token: string, view: boolean) {
  db()
    .prepare(
      `INSERT INTO counters(token,views,opens) VALUES(?,?,?) ON CONFLICT(token) DO UPDATE SET views=views+excluded.views,opens=opens+excluded.opens`,
    )
    .run(token, +view, +!view);
  // one timeline entry per lead per half hour, so a busy pitch page cannot flood the history (P16)
  if (view) {
    const row = db().prepare("SELECT id FROM leads WHERE token=?").get(token) as { id: string } | undefined;
    if (row) {
      const now = new Date();
      const recent = db()
        .prepare("SELECT 1 FROM activity WHERE lead_id=? AND type='pitch_view' AND ts>? LIMIT 1")
        .get(row.id, new Date(now.getTime() - 30 * 60000).toISOString());
      if (!recent) db().prepare("INSERT INTO activity(lead_id,ts,type,detail) VALUES(?,?,?,?)").run(row.id, now.toISOString(), "pitch_view", "Pitch page opened");
    }
  }
}
export function save(l: Lead) {
  transaction(() => write(l));
}
function write(l: Lead) {
  const prev = l.version;
  l.version++;
  const values = [l.version, l.share?.token || null, JSON.stringify(l), l.id];
  if (!prev)
    db()
      .prepare("INSERT INTO leads(rev,token,body,id) VALUES(?,?,?,?)")
      .run(...values);
  else if (
    !db()
      .prepare("UPDATE leads SET rev=?,token=?,body=? WHERE id=? AND rev=?")
      .run(...values, prev).changes
  )
    throw Error("Changed by another session. Refresh before editing.");
  const before = (db().prepare("SELECT stage FROM leads_index WHERE id=?").get(l.id) as { stage: string } | undefined)?.stage;
  syncIndex(db(), l);
  leadSaved(db(), l, before); // queues outgoing webhooks for created / stage changed / won
}
/** `check=false` skips the duplicate check; only for fixtures that are unique by construction. */
export function add(profiles: Profile[], check = true) {
  return transaction(() => {
    const seen = new Set<string>(),
      ids: string[] = [];
    // one pass over the existing leads, then O(1) lookups per new profile
    if (check) for (const l of all()) for (const k of dupKeys(l.profile)) seen.add(k);
    const screen = screener();
    for (const p of profiles) {
      const keys = check ? dupKeys(p) : [];
      if (keys.some((k) => seen.has(k))) continue;
      // erased people and the do-not-contact list are never re-added (P17)
      if (!screen(p).ok) continue;
      const l: Lead = {
        profile: p,
        id: randomUUID(),
        version: 0,
        stage: "New",
        created: new Date().toISOString(),
        events: [],
        follow: "",
        blocked: false,
        files: [],
        views: 0,
        opens: 0,
        sent: 0,
      };
      log(l, "Added from " + (p.source || "manual entry"));
      save(l);
      ids.push(l.id);
      for (const k of keys) seen.add(k);
    }
    return ids;
  });
}
export function asset(lead: string, data: Uint8Array) {
  const id = randomUUID();
  db().prepare("INSERT INTO assets VALUES(?,?,?)").run(id, lead, data);
  return id;
}
export function readAsset(id: string, lead: string) {
  const row = db()
    .prepare("SELECT data FROM assets WHERE id=? AND lead=?")
    .get(id, lead) as { data: Uint8Array } | undefined;
  if (!row) throw Error("Missing asset");
  return Buffer.from(row.data);
}
export function remove(l: Lead) {
  transaction(() => {
    // index rows go first: leads_fts is keyed by the lead's rowid
    dropIndex(db(), l.id);
    if (
      !db()
        .prepare("DELETE FROM leads WHERE id=? AND rev=?")
        .run(l.id, l.version).changes
    )
      throw Error("Refresh first");
    db().prepare("DELETE FROM assets WHERE lead=?").run(l.id);
    if (l.share)
      db().prepare("DELETE FROM counters WHERE token=?").run(l.share.token);
  });
}
