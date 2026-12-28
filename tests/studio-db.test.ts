import { test, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
const { DatabaseSync } = (await import("node:module")).createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
import { profile } from "../lib/studio/model";
import { schemaVersion, latest, migrate } from "../lib/studio/migrate";
import {
  add,
  all,
  closeDb,
  db,
  get,
  remove,
  save,
  rebuildLeadIndex,
} from "../lib/studio/store";
import { fakeProfiles } from "../scripts/studio/seed";

const dir = "exports/studio-db-test-" + randomUUID();
beforeAll(() => {
  process.env.STUDIO_DIR = dir;
});
afterAll(() => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});

const count = (t: string) =>
  (db().prepare(`SELECT count(*) n FROM ${t}`).get() as { n: number }).n;

test("fresh database is migrated and creates the v3 tables", () => {
  expect(schemaVersion(db())).toBe(latest);
  for (const t of [
    "leads_index",
    "leads_fts",
    "messages",
    "send_log",
    "suppression",
  ])
    expect(() => count(t)).not.toThrow();
});

test("save, edit and delete keep leads_index and leads_fts in step", () => {
  const [id] = add([
    profile.parse({
      name: "Index Sync Co",
      industry: "Roofing",
      city: "Leeds",
      email: "a@example.org",
    }),
  ]);
  expect(count("leads_index")).toBe(count("leads"));
  const l = get(id);
  l.stage = "Qualified";
  l.profile = { ...l.profile, city: "Perth" };
  save(l);
  const row = db()
    .prepare("SELECT stage,city,has_email FROM leads_index WHERE id=?")
    .get(id);
  expect(row).toMatchObject({
    stage: "Qualified",
    city: "Perth",
    has_email: 1,
  });
  expect(
    db()
      .prepare("SELECT count(*) n FROM leads_fts WHERE leads_fts MATCH 'perth'")
      .get(),
  ).toMatchObject({ n: 1 });
  remove(get(id));
  expect(
    db().prepare("SELECT count(*) n FROM leads_index WHERE id=?").get(id),
  ).toMatchObject({ n: 0 });
  expect(
    db().prepare("SELECT count(*) n FROM leads_fts WHERE id=?").get(id),
  ).toMatchObject({ n: 0 });
});

test("a stale save is rejected and does not touch the index", () => {
  const [id] = add([profile.parse({ name: "Stale Co" })]);
  const a = get(id),
    b = get(id);
  a.stage = "Qualified";
  save(a);
  b.stage = "Lost";
  expect(() => save(b)).toThrow(/another session/);
  expect(
    db().prepare("SELECT stage FROM leads_index WHERE id=?").get(id),
  ).toMatchObject({ stage: "Qualified" });
});

test("old database without v3 tables upgrades with no data loss and a backup", () => {
  const old = join(dir, "old");
  mkdirSync(old, { recursive: true });
  const file = join(old, "studio.sqlite");
  const d = new DatabaseSync(file);
  d.exec(`CREATE TABLE studio_settings(name TEXT PRIMARY KEY,value TEXT NOT NULL);
   CREATE TABLE leads(id TEXT PRIMARY KEY,rev INTEGER NOT NULL,token TEXT UNIQUE,body TEXT NOT NULL);`);
  const body = (n: string) =>
    JSON.stringify({
      id: n,
      version: 1,
      stage: "New",
      created: "2025-01-01T00:00:00.000Z",
      events: [],
      profile: profile.parse({
        name: "Legacy " + n,
        industry: "Dental",
        city: "Lisbon",
      }),
      sent: 0,
    });
  d.prepare("INSERT INTO leads VALUES(?,?,?,?)").run("l1", 1, null, body("l1"));
  d.prepare("INSERT INTO leads VALUES(?,?,?,?)").run("l2", 1, null, body("l2"));
  expect(schemaVersion(d)).toBe(0);
  migrate(d, file, true);
  expect(schemaVersion(d)).toBe(latest);
  expect(d.prepare("SELECT count(*) n FROM leads").get()).toMatchObject({
    n: 2,
  });
  expect(d.prepare("SELECT count(*) n FROM leads_index").get()).toMatchObject({
    n: 2,
  });
  expect(readdirSync(old).some((f) => f.includes(".bak-0"))).toBe(true);
  expect(migrate(d, file, true)).toBe(latest); // idempotent
  d.close();
});

test("seeds 5,000 leads and rebuilds the index in under 10 seconds", () => {
  const before = all().length;
  add(fakeProfiles(5000, "perf"), false);
  expect(all().length).toBe(before + 5000);
  const t = Date.now();
  const n = rebuildLeadIndex();
  expect(Date.now() - t).toBeLessThan(10_000);
  expect(n).toBe(before + 5000);
  expect(count("leads_index")).toBe(n);
  expect(count("leads_fts")).toBe(n);
  expect(existsSync(dir)).toBe(true);
}, 60_000); // the 10 s bound above is for the rebuild; seeding 5,000 leads through save() (index, webhooks hook) shares the test timeout
