import { test, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
const { DatabaseSync } = (await import("node:module")).createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite"); // vite cannot resolve node:sqlite itself
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { latest, migrate, schemaVersion } from "../lib/studio/migrate";
import { profile } from "../lib/studio/model";
import { add, closeDb, db, get, save } from "../lib/studio/store";
import { boardLeads, listLeads, parseQuery } from "../lib/studio/api/leads-list";
import { bulk, move } from "../lib/studio/api/bulk";
import { dashboard } from "../lib/studio/api/dashboard";
import {
  addTask,
  deleteTask,
  saveTags,
  setTask,
  tasksFor,
  timeline,
  workspace,
} from "../lib/studio/api/workspace";

const dir = "exports/studio-p2-test-" + randomUUID();
const now = new Date("2026-06-10T12:00:00Z");
const q = (s = "") => parseQuery(new URLSearchParams(s));
let ids: string[] = [];

beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  delete process.env.STUDIO_SENDER;
  ids = add(
    ["Alpha", "Bravo", "Charlie", "Delta"].map((name, i) =>
      profile.parse({
        name,
        industry: i % 2 ? "Dental" : "Roofing",
        city: "Leeds" + i,
        state: "Missing",
        phone: "+1555000" + i,
      }),
    ),
  );
  const a = get(ids[0]);
  a.follow = "2026-06-01";
  save(a);
  const b = get(ids[1]);
  b.follow = "2026-06-10";
  save(b);
  const c = get(ids[2]);
  c.follow = "2026-06-20";
  c.stage = "Qualified";
  save(c);
});
afterAll(() => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});

test("bulk stage change reports previous stages and can be undone", () => {
  const r = bulk({ action: "stage", ids: [ids[0], ids[1]], stage: "Qualified" });
  expect(r.changed).toBe(2);
  expect(get(ids[0]).stage).toBe("Qualified");
  expect(listLeads(q("stage=Qualified"), now).total).toBe(3);
  // undo with the previous stages
  const undo = move({
    moves: r.previous.map((p) => ({ id: p.id, stage: p.stage })),
  });
  expect(undo.changed).toBe(2);
  expect(get(ids[0]).stage).toBe("New");
  expect(listLeads(q("stage=Qualified"), now).total).toBe(1);
  // same stage again is skipped, unknown ids are skipped
  expect(
    bulk({ action: "stage", ids: [ids[2], randomUUID()], stage: "Qualified" }),
  ).toMatchObject({ changed: 0, skipped: 2 });
});

test("bulk tag writes leads_index.tags and the tag filter finds it", () => {
  expect(bulk({ action: "tag", ids: [ids[0], ids[3]], tag: "hot lead" }).changed).toBe(2);
  expect(bulk({ action: "tag", ids: [ids[0]], tag: "Hot Lead" }).changed).toBe(0);
  const row = db()
    .prepare("SELECT tags FROM leads_index WHERE id=?")
    .get(ids[0]) as { tags: string };
  expect(row.tags).toBe("hot lead");
  expect(listLeads(q("tag=hot lead"), now).total).toBe(2);
  expect(() => bulk({ action: "tag", ids: [ids[0]], tag: "a,b" })).toThrow();
});

test("bulk by query resolves every matching lead", () => {
  const r = bulk({ action: "tag", query: "industry=Dental", tag: "dental" });
  expect(r.changed).toBe(2);
  expect(listLeads(q("tag=dental"), now).total).toBe(2);
});

test("suppress closes pitch, clears follow-up and updates the index", () => {
  const r = bulk({ action: "suppress", ids: [ids[3]] });
  expect(r.changed).toBe(1);
  const l = get(ids[3]);
  expect(l.blocked).toBe(true);
  expect(l.follow).toBe("");
  expect(listLeads(q("suppressed=1"), now).total).toBe(1);
  expect(bulk({ action: "suppress", ids: [ids[3]] }).changed).toBe(0);
});

test("bulk requires a target and valid input", () => {
  expect(() => bulk({ action: "suppress" })).toThrow(/Choose leads/);
  expect(() => bulk({ action: "stage", ids: [ids[0]], stage: "Nope" })).toThrow();
});

test("board returns a column per stage with totals and capped cards", () => {
  const b = boardLeads(q(), 1, now);
  expect(b.columns).toHaveLength(10);
  const total = b.columns.reduce((n, c) => n + c.total, 0);
  expect(total).toBe(b.total);
  const nw = b.columns.find((c) => c.stage === "New")!;
  expect(nw.total).toBeGreaterThan(1);
  expect(nw.items).toHaveLength(1);
  const filtered = boardLeads(q("industry=Dental"), 20, now);
  expect(filtered.total).toBe(2);
});

test("tasks and tags on the workspace, merged into the timeline", () => {
  const id = ids[0];
  const t = addTask(id, { title: "Call owner", due: "2026-06-09" });
  expect(tasksFor(id)).toHaveLength(1);
  expect(() => addTask(id, { title: "  " })).toThrow();
  expect(() => addTask(id, { title: "x", due: "tomorrow" })).toThrow();
  setTask(id, t, true);
  expect(tasksFor(id)[0].done).toBe(1);
  expect(() => setTask(ids[1], t, false)).toThrow(/not found/);
  const l = get(id);
  saveTags(id, l.version, ["vip", "vip", "Referral"]);
  expect(get(id).tags).toEqual(["vip", "Referral"]);
  expect(() => saveTags(id, 1, ["x"])).toThrow(/Record changed/);
  const w = workspace(id);
  const text = w.timeline.map((e) => e.text).join("|");
  expect(text).toContain("Task added · Call owner");
  expect(text).toContain("Task done · Call owner");
  expect(text).toContain("Tags · vip, Referral");
  const times = timeline(get(id)).map((e) => e.ts);
  expect([...times].sort().reverse()).toEqual(times);
  deleteTask(id, t);
  expect(tasksFor(id)).toHaveLength(0);
});

test("dashboard queue, cards and warnings", () => {
  const t = addTask(ids[1], { title: "Send quote", due: "2026-06-10" });
  addTask(ids[1], { title: "Later", due: "2026-07-01" });
  const d = dashboard(now);
  expect(d.today).toBe("2026-06-10");
  // Alpha (06-01) and Bravo (06-10) are due, Charlie (06-20) is not, Delta is suppressed
  expect(d.queue.followUps.items.map((i) => i.name)).toEqual(["Alpha", "Bravo"]);
  expect(d.queue.followUps.total).toBe(2);
  expect(d.queue.tasks.items.map((i) => i.detail)).toEqual(["Send quote"]);
  expect(d.queue.sendNow.total).toBe(0);
  expect(d.queue.replies.total).toBe(0);
  // New/Qualified leads without a draft, suppressed excluded
  expect(d.queue.demos.total).toBe(3);
  expect(d.cards.total).toBe(4);
  expect(d.cards.funnel.find((f) => f.stage === "New")!.count).toBe(3);
  expect(d.cards.reply7.rate).toBeNull();
  expect(d.warnings.map((w) => w.id)).toContain("sender");
  setTask(ids[1], t, true);
  expect(dashboard(now).queue.tasks.total).toBe(0);
});

test("dashboard counts messages once they exist", () => {
  const ins = db().prepare(
    "INSERT INTO messages(id,lead_id,channel,kind,body,status,scheduled_at,sent_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
  );
  const at = "2026-06-10T08:00:00.000Z";
  ins.run("m1", ids[0], "email", "first", "x", "approved", "2026-06-10T09:00:00.000Z", null, at);
  ins.run("m2", ids[0], "email", "first", "x", "scheduled", "2026-06-11T09:00:00.000Z", null, at);
  ins.run("m3", ids[1], "email", "first", "x", "sent", null, at, at);
  ins.run("m4", ids[2], "whatsapp", "first", "x", "replied", null, at, at);
  ins.run("m5", ids[2], "whatsapp", "reply", "Interested, call me", "replied", null, at, at);
  const d = dashboard(now);
  expect(d.queue.sendNow.total).toBe(1);
  expect(d.queue.replies.items[0].detail).toContain("Interested");
  expect(d.cards.sentToday).toEqual({ email: 1, whatsapp: 1 });
  expect(d.cards.reply7).toMatchObject({ sent: 2, replied: 1, rate: 0.5 });
});

test("a database migrated by P1 gains the dashboard columns and keeps its rows", () => {
  const old = dir + "-p1";
  mkdirSync(old, { recursive: true });
  const file = join(old, "studio.sqlite");
  const d = new DatabaseSync(file);
  d.exec(`CREATE TABLE studio_settings(name TEXT PRIMARY KEY,value TEXT NOT NULL);
   CREATE TABLE leads(id TEXT PRIMARY KEY,rev INTEGER NOT NULL,token TEXT UNIQUE,body TEXT NOT NULL);`);
  migrate(d, file, false); // current schema first, then rebuild the P1 shape of leads_index
  d.exec("DROP TABLE leads_index");
  d.exec(`CREATE TABLE leads_index(id TEXT PRIMARY KEY,name TEXT NOT NULL DEFAULT '',industry TEXT NOT NULL DEFAULT '',
   city TEXT NOT NULL DEFAULT '',stage TEXT NOT NULL DEFAULT '',state TEXT NOT NULL DEFAULT '',score INTEGER NOT NULL DEFAULT 0,
   source TEXT NOT NULL DEFAULT '',email TEXT NOT NULL DEFAULT '',phone TEXT NOT NULL DEFAULT '',has_email INTEGER NOT NULL DEFAULT 0,
   has_phone INTEGER NOT NULL DEFAULT 0,tags TEXT NOT NULL DEFAULT '',owner_note TEXT NOT NULL DEFAULT '',last_activity TEXT NOT NULL DEFAULT '',
   next_action_at TEXT NOT NULL DEFAULT '',suppressed INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL DEFAULT '',
   updated_at TEXT NOT NULL DEFAULT '',search TEXT NOT NULL DEFAULT '')`);
  d.exec("DROP TABLE IF EXISTS schema_migrations"); // a database from before the ledger only has the single marker
  d.prepare("UPDATE studio_settings SET value='2' WHERE name='schema_version'").run();
  d.prepare("INSERT INTO leads VALUES(?,?,?,?)").run(
    "l1",
    1,
    null,
    JSON.stringify({
      id: "l1",
      version: 1,
      stage: "New",
      created: "2025-01-01T00:00:00.000Z",
      events: [],
      tags: ["a", "b"],
      profile: profile.parse({ name: "Legacy" }),
      sent: 2,
    }),
  );
  expect(schemaVersion(d)).toBe(2);
  expect(migrate(d, file, true)).toBe(latest);
  const row = d.prepare("SELECT has_demo,sent,tags FROM leads_index WHERE id='l1'").get();
  expect(row).toMatchObject({ has_demo: 0, sent: 2, tags: "a,b" });
  d.close();
  rmSync(old, { recursive: true, force: true });
});
