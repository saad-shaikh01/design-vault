import { afterAll, beforeEach, expect, test } from "vitest";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyRegions, contrast, run } from "../scripts/extract";

const fixture = join(__dirname, "fixtures/extract");
const golden = join(fixture, "golden");
const scratch = mkdtempSync(join(tmpdir(), "extract-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

let work = "";
let n = 0;
const tpl = () => join(work, "templates/demo/fixture");
const args = (...extra: string[]) => [
  "--id",
  "FIX-001",
  "--root",
  join(work, "templates"),
  "--public",
  join(work, "public/templates"),
  "--out",
  join(work, "reports"),
  "--max-image-kb",
  "40",
  ...extra,
];
beforeEach(() => {
  work = join(scratch, "w" + n++);
  cpSync(join(fixture, "input"), work, { recursive: true });
});
const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const snapshot = (d: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(d, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => {
        const p = join(e.parentPath, e.name);
        return [p.slice(d.length), readFileSync(p).toString("base64")];
      }),
  );
async function all(extra: string[] = []) {
  const out: string[] = [];
  for (const c of ["tokens", "assets", "docs"])
    out.push((await run(c, args(...extra))).out);
  return out;
}
function check(name: string, actual: string) {
  const p = join(golden, name);
  if (process.env.UPDATE_GOLDEN) {
    mkdirSync(golden, { recursive: true });
    writeFileSync(p, actual);
  }
  expect(actual).toBe(read(p));
}

test("golden files for tokens, assets, DESIGN.md and MOTION.md", async () => {
  await all();
  check("tokens.json", read(join(tpl(), "tokens.json")));
  check("assets.json", read(join(tpl(), "assets.json")));
  check("DESIGN.md", read(join(tpl(), "DESIGN.md")));
  check("MOTION.md", read(join(tpl(), "MOTION.md")));
  check(
    "tokens-report.json",
    read(join(work, "reports/FIX-001/tokens-report.json")),
  );
  check(
    "assets-report.json",
    read(join(work, "reports/FIX-001/assets-report.json")),
  );
});

test("tokens keep tokens.json values, report drift, skips and contrast failures", async () => {
  const [out] = await all();
  const t = JSON.parse(read(join(tpl(), "tokens.json")));
  expect(t.colors.ink).toBe("#111111");
  expect(t.colors.paper).toBe("#fafafa");
  expect(t.colors.glow).toBeUndefined();
  expect(t.fonts.display).toBe("Fixture Display, serif");
  expect(out).toMatch(/contrast 1\/3 fail/);
  expect(out).toMatch(/FAIL \.hero #bbbbbb on #fafafa/);
  expect(out).toMatch(/drift colors\.ink/);
});

test("assets report oversized, unused, missing alt and keep hand-written fields", async () => {
  const [, out] = await all();
  const list = JSON.parse(read(join(tpl(), "assets.json")));
  const hero = list.find((a: { path: string }) => a.path === "hero.png");
  expect(hero).toMatchObject({
    alt: "A grey square",
    license: "Owned",
    width: 64,
    height: 48,
    format: "png",
  });
  expect(out).toMatch(/oversized big\.png/);
  expect(out).toMatch(/unused unused\.png/);
  expect(out).toMatch(/1 img without alt/);
  expect(
    list.find((a: { path: string }) => a.path === "clip.mp4"),
  ).toBeTruthy();
});

test("docs leave research, rationale and licensing as TODO(owner/agent)", async () => {
  await all();
  const d = read(join(tpl(), "DESIGN.md"));
  expect(d).toMatch(/## Research\n\nTODO\(owner\/agent\)/);
  expect(d).toMatch(/TODO\(owner\/agent\): licensing/);
  expect(d).not.toMatch(/^Research: none/m);
});

test("second run is idempotent and changes nothing on disk", async () => {
  await all();
  const before = snapshot(work);
  const second = await all();
  const now = snapshot(work);
  expect(Object.keys(now)).toEqual(Object.keys(before));
  expect(
    Object.keys(now).filter(
      (k) => !k.includes("reports") && now[k] !== before[k],
    ),
  ).toEqual([]);
  for (const line of second.filter((x) => x.includes("wrote:")))
    expect(line).toMatch(/wrote: nothing/);
});

test("hand-written sections survive; only marked regions are regenerated", async () => {
  await all();
  const p = join(tpl(), "DESIGN.md");
  const edited = read(p)
    .replace(
      "## Research\n\nTODO(owner/agent)",
      "## Research\n\nHAND WRITTEN NOTES",
    )
    .replace("| `/about`", "| `/stale`");
  writeFileSync(
    p,
    "Intro written by a human.\n\n" + edited + "\n## Extra\n\nKept.\n",
  );
  writeFileSync(
    join(tpl(), "pages/Contact.tsx"),
    "export default function C() {\n  return null;\n}\n",
  );
  await run("docs", args());
  const after = read(p);
  expect(after).toContain("Intro written by a human.");
  expect(after).toContain("HAND WRITTEN NOTES");
  expect(after).toContain("## Extra\n\nKept.");
  expect(after).toContain("| `/about`");
  expect(after).not.toContain("/stale");
});

test("a file without markers gets regions appended, text kept", () => {
  const out = applyRegions("# Mine\n\nhand text\n", { routes: "table" });
  expect(out.startsWith("# Mine\n\nhand text\n")).toBe(true);
  expect(out).toContain(
    "<!-- vault:auto:begin routes -->\ntable\n<!-- vault:auto:end routes -->",
  );
  expect(applyRegions(out, { routes: "table" })).toBe(out);
});

test("--dry-run writes nothing into the template", async () => {
  const before = snapshot(work);
  const out = await all(["--dry-run"]);
  const now = snapshot(work);
  for (const k of Object.keys(now))
    if (!k.includes("reports")) expect(now[k]).toBe(before[k]);
  expect(Object.keys(now).filter((k) => !k.includes("reports"))).toEqual(
    Object.keys(before),
  );
  expect(existsSync(join(tpl(), "DESIGN.md"))).toBe(false);
  expect(out.join("\n")).toMatch(/dry-run/);
});

test("summaries are short and unknown ids fail clearly", async () => {
  for (const o of await all())
    expect(o.split("\n").length).toBeLessThanOrEqual(12);
  const bad = await run(
    "tokens",
    args().map((x) => (x === "FIX-001" ? "NOPE-1" : x)),
  );
  expect(bad.code).toBe(2);
  expect(bad.out).toMatch(/No template with id NOPE-1/);
});

test("contrast uses WCAG relative luminance", () => {
  expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 1);
  expect(contrast("#777", "#777777")).toBeCloseTo(1, 5);
});
