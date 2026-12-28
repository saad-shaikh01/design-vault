import { test, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
const { DatabaseSync } = (await import("node:module")).createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite"); // vite cannot resolve node:sqlite itself
import type { DatabaseSync as Db } from "node:sqlite";
import { appliedVersions, latest, migrate, migrations, pendingMigrations, schemaVersion } from "../lib/studio/migrate";

const dir = "exports/studio-migrate-test-" + randomUUID();
mkdirSync(dir, { recursive: true });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// same base tables the store creates before it calls migrate()
const base = (file: string) => {
  const d = new DatabaseSync(file);
  d.exec(`CREATE TABLE IF NOT EXISTS studio_settings(name TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS leads(id TEXT PRIMARY KEY,rev INTEGER NOT NULL,token TEXT UNIQUE,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY,lead TEXT NOT NULL,data BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS counters(token TEXT PRIMARY KEY, views INTEGER DEFAULT 0,opens INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS usage_month(month TEXT,service TEXT,attempts INTEGER DEFAULT 0,completed INTEGER DEFAULT 0,input INTEGER DEFAULT 0,output INTEGER DEFAULT 0,metered INTEGER DEFAULT 0,PRIMARY KEY(month,service));`);
  return d;
};
const tables = (d: Db) => new Set((d.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((r) => r.name));
const mark = (d: Db, v: number) =>
  d.prepare("INSERT INTO studio_settings(name,value) VALUES('schema_version',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").run(String(v));

test("migrations are unique, ascending and cover every phase range", () => {
  const v = migrations.map((m) => m.version);
  expect(v).toEqual([...v].sort((a, b) => a - b));
  expect(new Set(v).size).toBe(v.length);
  for (const must of [1, 8, 20, 30, 40, 50, 60, 70, 71, 72, 80, 90, 100]) expect(v).toContain(must);
  expect(latest).toBe(100);
});

test("fresh database: every migration runs once and is recorded", () => {
  const d = base(":memory:");
  expect(schemaVersion(d)).toBe(0);
  expect(migrate(d)).toBe(latest);
  expect([...appliedVersions(d)].sort((a, b) => a - b)).toEqual(migrations.map((m) => m.version));
  expect(pendingMigrations(d)).toHaveLength(0);
  expect(migrate(d)).toBe(latest); // idempotent
  expect((d.prepare("SELECT count(*) n FROM schema_migrations").get() as { n: number }).n).toBe(migrations.length);
  d.close();
});

test("every migration can run twice (they are all idempotent)", () => {
  const d = base(":memory:");
  migrate(d);
  for (const m of migrations) expect(() => m.up(d), `migration ${m.version} ${m.name}`).not.toThrow();
  d.close();
});

test("database with only the old schema_version=8 upgrades through 9..100 and keeps its backup", () => {
  mkdirSync(join(dir, "v8"), { recursive: true });
  const file = join(dir, "v8", "studio.sqlite");
  const d = base(file);
  for (const m of migrations.filter((x) => x.version <= 8)) {
    m.up(d);
    mark(d, m.version);
  }
  expect(schemaVersion(d)).toBe(8);
  expect(pendingMigrations(d).map((m) => m.version)).toEqual(migrations.filter((m) => m.version > 8).map((m) => m.version));
  expect(migrate(d, file, true)).toBe(latest);
  expect(existsSync(file + ".bak-8")).toBe(true);
  const rows = d.prepare("SELECT version,backfilled FROM schema_migrations ORDER BY version").all() as { version: number; backfilled: number }[];
  expect(rows.map((r) => r.version)).toEqual(migrations.map((m) => m.version));
  expect(rows.filter((r) => r.backfilled).map((r) => r.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); // only what the old marker proves
  expect(tables(d)).toContain("contacts"); // v90
  expect(tables(d)).toContain("users"); // v70
  d.close();
});

test("a database that ran only version 40 gets 20 and 30 applied later, without re-running 40", () => {
  const d = base(":memory:");
  // new-runner state: 1-8 and 40 applied, nothing else
  const ledger = d.exec(`CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,name TEXT NOT NULL DEFAULT '',applied_at TEXT NOT NULL,backfilled INTEGER NOT NULL DEFAULT 0)`);
  void ledger;
  for (const m of migrations.filter((x) => x.version <= 8 || x.version === 40)) {
    m.up(d);
    d.prepare("INSERT INTO schema_migrations(version,name,applied_at) VALUES(?,?,?)").run(m.version, m.name, "2026-01-01T00:00:00Z");
  }
  mark(d, 40);
  expect(tables(d)).not.toContain("pitch_events"); // v30
  expect(schemaVersion(d)).toBe(40);
  expect(pendingMigrations(d).map((m) => m.version)).toContain(30);
  expect(pendingMigrations(d).map((m) => m.version)).not.toContain(40);
  const stamp = d.prepare("SELECT applied_at a FROM schema_migrations WHERE version=40").get() as { a: string };
  expect(migrate(d)).toBe(latest);
  expect(tables(d)).toContain("pitch_events");
  expect([...appliedVersions(d)].sort((a, b) => a - b)).toEqual(migrations.map((m) => m.version));
  expect((d.prepare("SELECT applied_at a FROM schema_migrations WHERE version=40").get() as { a: string }).a).toBe(stamp.a);
  d.close();
});

test("old single-marker database at 40 (no ledger) runs the sibling ranges it never had", () => {
  const d = base(":memory:");
  for (const m of migrations.filter((x) => x.version <= 8 || x.version === 40)) m.up(d);
  mark(d, 40);
  expect(tables(d)).not.toContain("schema_migrations");
  expect(pendingMigrations(d).map((m) => m.version)).toEqual(migrations.map((m) => m.version).filter((v) => v > 8 && v !== 40));
  migrate(d);
  expect(pendingMigrations(d)).toHaveLength(0);
  expect(tables(d)).toContain("pitch_events"); // v30 was skipped by the old runner and is applied now
  d.close();
});

test("a failing migration rolls back alone and the earlier ones stay applied", () => {
  const d = base(":memory:");
  const victim = migrations.find((m) => m.version === 60)!;
  const real = victim.up;
  victim.up = () => {
    throw new Error("boom");
  };
  try {
    expect(() => migrate(d)).toThrow("boom");
  } finally {
    victim.up = real;
  }
  expect(appliedVersions(d).has(50)).toBe(true);
  expect(appliedVersions(d).has(60)).toBe(false);
  expect(migrate(d)).toBe(latest);
  d.close();
});
