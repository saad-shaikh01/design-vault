import { test, expect } from "vitest";
import { readdirSync } from "node:fs";

/** Every Studio flow file must be in playwright.studio.ts (it uses an explicit order), or it silently never runs. */
test("playwright.studio.ts lists every tests/studio*.flow.ts", async () => {
  const cfg = (await import("../playwright.studio")).default as { testMatch: string[] };
  const listed = new Set(cfg.testMatch.map((g) => g.replace("**/", "")));
  const flows = readdirSync("tests").filter((f) => /^studio.*\.flow\.ts$/.test(f));
  expect(flows.length).toBeGreaterThanOrEqual(18);
  expect(flows.filter((f) => !listed.has(f)), "add to testMatch in playwright.studio.ts").toEqual([]);
  expect([...listed].filter((f) => !flows.includes(f)), "listed but missing").toEqual([]);
});
