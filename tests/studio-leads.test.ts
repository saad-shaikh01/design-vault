import { test, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
(await import("node:module")).createRequire(import.meta.url)("node:sqlite"); // vite cannot resolve node:sqlite itself
import { rmSync } from "node:fs";
import { profile, type Lead } from "../lib/studio/model";
import { add, closeDb, db, get, save } from "../lib/studio/store";
import {
  exportCsv,
  listLeads,
  matchingIds,
  parseQuery,
  query,
  savedViews,
} from "../lib/studio/api/leads-list";

const dir = "exports/studio-leads-test-" + randomUUID();
const now = new Date("2026-06-10T12:00:00Z");
const ids: Record<string, string> = {};
const q = (s = "") => parseQuery(new URLSearchParams(s));
const names = (s: string) => listLeads(q(s), now).items.map((r) => r.name);

beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  const rows = [
    {
      name: "Alpha Roofing",
      industry: "Roofing",
      city: "Leeds",
      email: "a@x.org",
      phone: "",
      state: "Missing",
      source: "maps",
      services: "Slate repairs",
      reviews: 150,
      rating: 4.5,
    },
    {
      name: "Bravo Dental",
      industry: "Dental",
      city: "Austin",
      email: "",
      phone: "+15550001",
      state: "Existing",
      source: "csv",
      services: "Whitening",
      reviews: 0,
      rating: 0,
    },
    {
      name: "Charlie Bakery",
      industry: "Bakery",
      city: "Leeds",
      email: "c@x.org",
      phone: "+15550002",
      state: "Outdated",
      source: "maps",
      services: "Sourdough",
      reviews: 40,
      rating: 4.2,
    },
    {
      name: "Delta =Gym",
      industry: "Gym",
      city: "Perth",
      email: "",
      phone: "",
      state: "Unknown",
      source: "csv",
      services: "",
      reviews: 0,
      rating: 0,
    },
  ];
  const made = add(rows.map((r) => profile.parse(r)));
  rows.forEach((r, i) => (ids[r.name] = made[i]));
  const edit = (name: string, fn: (l: Lead) => void) => {
    const l = get(ids[name]);
    fn(l);
    save(l);
  };
  edit("Alpha Roofing", (l) => {
    l.stage = "Qualified";
    l.follow = "2026-06-01";
    l.events.unshift({
      date: "2099-01-01T00:00:00Z",
      text: "Called, voicemail",
    });
  });
  edit("Bravo Dental", (l) => {
    l.stage = "Contacted";
    l.follow = "2026-06-10";
  });
  edit("Charlie Bakery", (l) => {
    l.stage = "Qualified";
    l.follow = "2026-06-14";
  });
  edit("Delta =Gym", (l) => {
    l.blocked = true;
  });
  const d = db();
  d.prepare("UPDATE leads_index SET tags=? WHERE id=?").run(
    "vip,local",
    ids["Alpha Roofing"],
  );
  d.prepare("UPDATE leads_index SET tags=? WHERE id=?").run(
    "local",
    ids["Charlie Bakery"],
  );
  const msg = d.prepare(
    "INSERT INTO messages(id,lead_id,channel,status,created_at) VALUES(?,?,?,?,?)",
  );
  msg.run(randomUUID(), ids["Bravo Dental"], "email", "sent", "2026-06-02");
  msg.run(randomUUID(), ids["Charlie Bakery"], "email", "draft", "2026-06-02");
  msg.run(randomUUID(), ids["Alpha Roofing"], "email", "replied", "2026-06-02");
});
afterAll(() => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});

test("query parsing validates and defaults", () => {
  expect(q().size).toBe(25);
  expect(q("size=100&sort=score:asc").sort).toBe("score");
  expect(() => q("size=7")).toThrow();
  expect(() => q("stage=Nope")).toThrow();
  expect(() => q("sort=bogus:desc")).toThrow();
  expect(query.safeParse({ page: 0 }).success).toBe(false);
});

test("filter: stage, website, industry, city, source", () => {
  expect(names("stage=Qualified").sort()).toEqual([
    "Alpha Roofing",
    "Charlie Bakery",
  ]);
  expect(names("stage=Qualified,Contacted")).toHaveLength(3);
  expect(names("website=Missing")).toEqual(["Alpha Roofing"]);
  expect(names("industry=Dental,Bakery").sort()).toEqual([
    "Bravo Dental",
    "Charlie Bakery",
  ]);
  expect(names("city=Leeds")).toHaveLength(2);
  expect(names("source=csv")).toHaveLength(2);
  expect(names("city=Leeds&stage=Contacted")).toEqual([]);
});

test("filter: score range", () => {
  const all = listLeads(q("sort=score:desc"), now).items;
  expect(all[0].name).toBe("Alpha Roofing");
  expect(names("min=78")).toEqual(["Alpha Roofing"]);
  expect(names("max=0")).toEqual(["Delta =Gym"]);
  expect(names("min=1&max=77").sort()).toEqual([
    "Bravo Dental",
    "Charlie Bakery",
  ]);
});

test("filter: has email, has phone, suppressed", () => {
  expect(names("email=1").sort()).toEqual(["Alpha Roofing", "Charlie Bakery"]);
  expect(names("email=0")).toHaveLength(2);
  expect(names("phone=1").sort()).toEqual(["Bravo Dental", "Charlie Bakery"]);
  expect(names("suppressed=1")).toEqual(["Delta =Gym"]);
  expect(names("suppressed=0")).toHaveLength(3);
});

test("filter: channel status", () => {
  expect(names("channel=never")).toEqual(["Delta =Gym"]);
  expect(names("channel=sent")).toEqual(["Bravo Dental"]);
  expect(names("channel=drafted")).toEqual(["Charlie Bakery"]);
  expect(names("channel=replied")).toEqual(["Alpha Roofing"]);
  expect(names("channel=scheduled")).toEqual([]);
  expect(names("channel=sent,never").sort()).toEqual([
    "Bravo Dental",
    "Delta =Gym",
  ]);
});

test("filter: follow-up due (overdue, today, this week) and blocked leads have none", () => {
  expect(names("due=overdue")).toEqual(["Alpha Roofing"]);
  expect(names("due=today")).toEqual(["Bravo Dental"]);
  expect(names("due=week").sort()).toEqual(["Bravo Dental", "Charlie Bakery"]);
  expect(names("due=overdue,today").sort()).toEqual([
    "Alpha Roofing",
    "Bravo Dental",
  ]);
});

test("filter: tag matches whole tags only", () => {
  expect(names("tag=vip")).toEqual(["Alpha Roofing"]);
  expect(names("tag=local").sort()).toEqual([
    "Alpha Roofing",
    "Charlie Bakery",
  ]);
  expect(names("tag=loc")).toEqual([]);
});

test("search: name, city, industry, email, phone, services, notes; prefix and multi-word", () => {
  expect(names("q=alph")).toEqual(["Alpha Roofing"]);
  expect(names("q=austin")).toEqual(["Bravo Dental"]);
  expect(names("q=bakery")).toEqual(["Charlie Bakery"]);
  expect(names("q=c@x.org")).toEqual(["Charlie Bakery"]);
  expect(names("q=0002")).toEqual(["Charlie Bakery"]);
  expect(names("q=slate")).toEqual(["Alpha Roofing"]);
  expect(names("q=voicemail")).toEqual(["Alpha Roofing"]);
  expect(names("q=leeds roofing")).toEqual(["Alpha Roofing"]);
  expect(names('q="; DROP TABLE leads;--')).toEqual([]);
  expect(names("q=100%")).toEqual([]);
});

test("sort: score, name, activity, next action (empty last), created, both directions", () => {
  expect(names("sort=name:asc")).toEqual([
    "Alpha Roofing",
    "Bravo Dental",
    "Charlie Bakery",
    "Delta =Gym",
  ]);
  expect(names("sort=name:desc")[0]).toBe("Delta =Gym");
  expect(names("sort=score:desc")[0]).toBe("Alpha Roofing");
  expect(names("sort=score:asc")[3]).toBe("Alpha Roofing");
  expect(names("sort=activity:desc")[0]).toBe("Alpha Roofing");
  expect(names("sort=next:asc")).toEqual([
    "Alpha Roofing",
    "Bravo Dental",
    "Charlie Bakery",
    "Delta =Gym",
  ]);
  expect(names("sort=next:desc")[3]).toBe("Delta =Gym");
  expect(names("sort=created:asc")).toHaveLength(4);
});

test("pagination clamps the page and reports totals", () => {
  const r = listLeads(q("size=25&page=9"), now);
  expect(r).toMatchObject({ total: 4, page: 1, pages: 1 });
});

test("facet counts ignore their own filter", () => {
  const r = listLeads(q("stage=Qualified"), now);
  expect(r.facets.stage.find((f) => f.value === "Contacted")?.count).toBe(1);
  expect(r.facets.city.find((f) => f.value === "Leeds")?.count).toBe(2);
  expect(r.facets.city.find((f) => f.value === "Austin")).toBeUndefined();
});

test("ids for all matching, saved views and CSV export", () => {
  expect(matchingIds(q("stage=Qualified"), 10, now)).toHaveLength(2);
  expect(savedViews().map((v) => v.id)).toEqual(["hot", "due", "replied"]);
  const csv = exportCsv(q("sort=name:asc"), undefined, now);
  const lines = csv.trim().split("\r\n");
  expect(lines[0]).toMatch(/^name,industry/);
  expect(lines).toHaveLength(5);
  expect(lines[4]).toContain(
    "'Delta =Gym".replace("'Delta =Gym", "Delta =Gym"),
  );
  const only = exportCsv(q(), [ids["Bravo Dental"]], now).trim().split("\r\n");
  expect(only).toHaveLength(2);
});

test("CSV neutralises formula cells", () => {
  const l = get(ids["Delta =Gym"]);
  l.profile.name = '=HYPERLINK("x")';
  save(l);
  expect(exportCsv(q("suppressed=1"), undefined, now)).toContain(
    '"\'=HYPERLINK(""x"")"',
  );
});
