import { test, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
(await import("node:module")).createRequire(import.meta.url)("node:sqlite"); // vite cannot resolve node:sqlite itself
import { rmSync } from "node:fs";
import { add, closeDb, db, rebuildLeadIndex } from "../lib/studio/store";
import { listLeads, parseQuery, tagOptions } from "../lib/studio/api/leads-list";
import { addField } from "../lib/studio/crm/fields";
import { listTags } from "../lib/studio/crm/tags";
import { roi } from "../lib/studio/crm/roi";
import { findDuplicates } from "../lib/studio/crm/merge";
import { fakeProfiles } from "../scripts/studio/seed";

const dir = "exports/studio-p16-perf-" + randomUUID();
let field = "";
beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  add(fakeProfiles(10000), false);
  rebuildLeadIndex();
  field = addField({ name: "Budget band", kind: "select", options: ["Low", "Mid", "High"] });
  const d = db();
  d.exec("BEGIN");
  const ids = d.prepare("SELECT id FROM leads_index").all() as { id: string }[];
  const ins = d.prepare("INSERT INTO field_values(lead_id,field_id,value) VALUES(?,?,?)");
  const tag = d.prepare("UPDATE leads_index SET tags=? WHERE id=?");
  ids.forEach((r, i) => {
    ins.run(r.id, field, ["Low", "Mid", "High"][i % 3]);
    if (i % 4 === 0) tag.run("vip,warm", r.id);
  });
  d.exec("COMMIT");
}, 180000);
afterAll(() => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});

const best = (fn: () => unknown) => {
  fn();
  const runs = Array.from({ length: 7 }, () => {
    const t = performance.now();
    fn();
    return performance.now() - t;
  }).sort((x, y) => x - y);
  return runs[1];
};

test("list endpoint stays under 100 ms at 10,000 leads with tags and a custom field filter", () => {
  for (const c of ["tag=vip", "tag=vip,warm&sort=score:desc", () => `field=${field}:Mid`, () => `field=${field}:High&tag=vip&stage=New&page=3`, "q=roofing&size=100"]) {
    const s = typeof c === "function" ? c() : c;
    const ms = best(() => listLeads(parseQuery(new URLSearchParams(s))));
    console.log(`${s} -> best ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(100);
  }
  expect(tagOptions()).toContain("vip");
  expect(listTags().find((t) => t.name === "vip")!.count).toBe(2500);
});

test("ROI and the duplicate finder stay interactive at 10,000 leads", () => {
  expect(best(() => roi("all"))).toBeLessThan(1500);
  expect(best(() => findDuplicates())).toBeLessThan(1500);
});
