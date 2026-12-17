import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { duplicate, log, type Lead, type Profile } from "./model";
let connection: DatabaseSync | undefined;
export function db() {
  if (connection) return connection;
  const dir = process.env.STUDIO_DIR || ".studio";
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const d = new DatabaseSync(join(dir, "studio.sqlite"));
  d.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS studio_settings(name TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS usage_month(
 month TEXT,service TEXT,attempts INTEGER DEFAULT 0,completed INTEGER DEFAULT 0,
 input INTEGER DEFAULT 0,output INTEGER DEFAULT 0,metered INTEGER DEFAULT 0,PRIMARY KEY(month,service));
 CREATE TABLE IF NOT EXISTS leads(id TEXT PRIMARY KEY,rev INTEGER NOT NULL,token TEXT UNIQUE,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY,lead TEXT NOT NULL,data BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS counters(token TEXT PRIMARY KEY, views INTEGER DEFAULT 0,opens INTEGER DEFAULT 0);`);
  return (connection = d);
}
export function transaction<T>(fn: () => T) {
  const conn = db();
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
}
export function save(l: Lead) {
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
}
export function add(profiles: Profile[]) {
  return transaction(() => {
    const leads = all(),
      ids: string[] = [];
    for (const p of profiles) {
      if (leads.some((l) => duplicate(l.profile, p))) continue;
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
      leads.push(l);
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
