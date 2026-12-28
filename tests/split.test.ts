import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { run } from "../scripts/split";

const FIX = resolve(__dirname, "fixtures/split");
// Temp copies live under node_modules/.cache so react types resolve; never in templates/.
const TMP = resolve(__dirname, "../node_modules/.cache/split-test-" + process.pid);
afterAll(() => rmSync(TMP, { recursive: true, force: true }));

function copy(sub: string): string {
  const d = join(TMP, sub + "-" + Math.random().toString(36).slice(2, 7));
  mkdirSync(d, { recursive: true });
  cpSync(join(FIX, sub), d, { recursive: true });
  return d;
}
const tree = (d: string) => readdirSync(d, { recursive: true }).map(String).sort();

describe("component splitter", () => {
  it("dry-run is the default and writes nothing", async () => {
    const d = copy("ok");
    const before = tree(d);
    const r = await run(["--file", join(d, "Page.tsx")]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/dry-run: nothing written/);
    expect(r.out).toMatch(/render identical/);
    expect(tree(d)).toEqual(before);
  }, 60000);

  it("--write splits, preserves imports and renders the same", async () => {
    const d = copy("ok");
    const r = await run(["--file", join(d, "Page.tsx"), "--write"]);
    expect(r.out).toMatch(/written/);
    expect(r.code).toBe(0);
    expect(tree(join(d, "sections"))).toEqual(["Tally.tsx", "Hero.tsx", "Footer.tsx", "Header.tsx"].sort());
    const page = readFileSync(join(d, "Page.tsx"), "utf8");
    expect(page).toContain("<Hero />");
    expect(page).toContain('import Hero from "./sections/Hero"');
    expect(page).not.toContain("styles"); // moved with its blocks
    expect(page).toContain("metadata");
    expect(page).toContain("Money"); // still used by the page
    expect(page).toContain("use client");
    const hero = readFileSync(join(d, "sections/Hero.tsx"), "utf8");
    expect(hero).toContain('from "../page.module.css"');
    expect(hero).toContain('from "../util"');
    const counter = readFileSync(join(d, "sections/Tally.tsx"), "utf8");
    expect(counter).toContain('from "../Counter"');
    // a second run now refuses: sections already exist, and the page has no blocks left
    const again = await run(["--file", join(d, "Page.tsx"), "--write"]);
    expect(again.code).toBe(1);
  }, 60000);

  it("refuses ambiguous or unsafe pages and changes nothing", async () => {
    const cases: [string, RegExp][] = [
      ["local-dep.tsx", /declared locally/],
      ["unnamed.tsx", /no id or data-section/],
      ["props.tsx", /props or params/],
      ["expression.tsx", /expression/],
      ["single.tsx", /fewer than two/],
      ["duplicate.tsx", /two blocks would be named/],
      ["nondeterministic.tsx", /rendered HTML differs/],
    ];
    const d = copy("bad");
    const before = tree(d);
    for (const [f, re] of cases) {
      const r = await run(["--file", join(d, f), "--write"]);
      expect(r.code, f).toBe(1);
      expect(r.out, f).toMatch(re);
      expect(r.out).toMatch(/nothing changed/);
    }
    expect(tree(d)).toEqual(before);
    expect(existsSync(join(d, "sections"))).toBe(false);
  }, 120000);

  it("rejects --write with --dry-run and a missing file", async () => {
    expect((await run(["--file", "x.tsx", "--write", "--dry-run"])).code).toBe(2);
    expect((await run([])).code).toBe(2);
    expect((await run(["--file", "nope.tsx"])).code).toBe(1);
  });
});
