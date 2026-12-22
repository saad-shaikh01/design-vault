import { test, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
(await import("node:module")).createRequire(import.meta.url)("node:sqlite"); // vite cannot resolve node:sqlite itself
import { rmSync } from "node:fs";
import { add, closeDb, rebuildLeadIndex } from "../lib/studio/store";
import { listLeads, parseQuery } from "../lib/studio/api/leads-list";
import { fakeProfiles } from "../scripts/studio/seed";

const dir = "exports/studio-leads-perf-" + randomUUID();
beforeAll(() => {
  process.env.STUDIO_DIR = dir;
  add(fakeProfiles(10000), false);
  rebuildLeadIndex();
}, 120000);
afterAll(() => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});

test("list endpoint query stays under 100 ms at 10,000 leads", () => {
  const cases = [
    "",
    "stage=New&sort=score:desc",
    "q=roofing&size=100",
    "q=dent&industry=Dental,Gym&city=Leeds&min=10&sort=next:asc",
    "channel=never&due=overdue&page=50",
  ];
  for (const c of cases) {
    const qy = () => parseQuery(new URLSearchParams(c));
    listLeads(qy()); // warm the statement cache
    // second-best of 7 so one GC pause on a busy machine does not fail the budget
    const runs = Array.from({ length: 7 }, () => {
      const t = performance.now();
      listLeads(qy());
      return performance.now() - t;
    }).sort((x, y) => x - y);
    const ms = runs[1]; // second best of 7: robust to scheduler noise when test files run in parallel
    const r = listLeads(qy());
    console.log(
      `${c || "(none)"} -> ${r.total} rows, best ${ms.toFixed(1)} ms`,
    );
    expect(ms).toBeLessThan(100);
  }
});
