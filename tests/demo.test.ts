import { afterAll, expect, test } from "vitest";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import sharp from "sharp";
import { ESLint } from "eslint";
import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";
import { clientSchema, detectClaims, generate } from "../scripts/demo";

const FIX = resolve("tests/fixtures/demo");
// under the repo so node_modules resolves; exports/ is git-ignored
const scratch = resolve("exports", ".demo-test-" + process.pid);
mkdirSync(scratch, { recursive: true });
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const opts = (out: string, client = join(FIX, "client/client.json")) => ({
  template: "DEM-001",
  client,
  out,
  root: join(FIX, "templates"),
  pub: join(FIX, "public"),
  pkgPath: "package.json",
  build: false,
  force: false,
});
const read = (...p: string[]) => readFileSync(join(...p), "utf8");

test("fixture client produces a demo that passes type check and lint", async () => {
  const out = join(scratch, "ok");
  const r = await generate(opts(out));
  expect(r.ok, r.lines.join("\n")).toBe(true);
  const tpl = join(out, "templates/demo/cafe");
  expect(read(tpl, "tokens.json")).toContain("#eef4f1");
  expect(read(tpl, "sections/Hero.tsx")).toContain("#eef4f1"); // old hex literal swapped
  expect(read(tpl, "sections/Hero.tsx")).not.toContain("#f8edda");
  expect(read(tpl, "tokens.json")).toContain("Palatino");
  expect(read(tpl, "data.ts")).toContain("Harbor Bean Co");
  expect(read(tpl, "data.ts")).not.toContain("Fixture Roasters");
    expect(existsSync(join(out, "public/templates/DEM-001/hero.png"))).toBe(true); // client image written over the template path
  expect(read(tpl, "assets.json")).toContain("Harbor Bean storefront");
  expect((await sharp(join(out, "public/templates/DEM-001/hero.png")).metadata()).width).toBe(1);
  expect(read(tpl, "assets.json")).not.toContain("Cups on a counter");
  expect(read(out, "app/page.tsx")).toContain("templates/demo/cafe/pages/Home");
  expect(read(out, "package.json")).toContain("next");

  const tsc = spawnSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", join(out, "tsconfig.json")], { encoding: "utf8" });
  expect(tsc.stdout + tsc.stderr, "tsc").toBe("");
  const eslint = new ESLint({ cwd: out, overrideConfigFile: true, overrideConfig: [...next, ...ts] });
  const res = await eslint.lintFiles(["app/**/*.tsx", "templates/**/*.{ts,tsx}", "lib/**/*.ts"]);
  const errors = res.flatMap((x) => x.messages.filter((m) => m.severity === 2).map((m) => `${x.filePath}: ${m.message}`));
  expect(errors).toEqual([]);
}, 120000);

test("source template is never modified and nothing is written to templates/", async () => {
  const before = read(FIX, "templates/demo/cafe/data.ts");
  await generate(opts(join(scratch, "ro")));
  expect(read(FIX, "templates/demo/cafe/data.ts")).toBe(before);
  await expect(generate(opts("templates/x"))).rejects.toThrow(/Refusing/);
  await expect(generate(opts("public/x"))).rejects.toThrow(/Refusing/);
});

test("leftover fictional claims fail the run and are reported", async () => {
  const dir = join(scratch, "claims");
  mkdirSync(dir, { recursive: true });
  const c = JSON.parse(read(FIX, "client/client.json"));
  c.copy = { "Coffee worth waking up for": "Coffee for your morning" }; // leaves price, review, award, address
  writeFileSync(join(dir, "client.json"), JSON.stringify(c));
  cpSync(join(FIX, "client/storefront.png"), join(dir, "storefront.png"));
  const r = await generate(opts(join(scratch, "claims-out"), join(dir, "client.json")));
  expect(r.ok).toBe(false);
  const rules = new Set(r.findings.map((f) => f.rule));
  for (const x of ["fake-price", "fake-review", "fake-award", "fake-address"]) expect(rules.has(x), x).toBe(true);
  expect(r.lines.join("\n")).toContain("FAIL");
  expect(r.lines.length).toBeLessThan(15);
});

test("detector: positive and negative fixtures", () => {
  const own = { templateNames: ["Morrow"], ownedValues: ["$25", "hello@x.example"] };
  const pos: Record<string, string> = {
    "a.tsx": "<p>Rated 4.9/5 by 1,200 reviews</p>\n<p>Winner of Best of Austin</p>\n<p>Call 555-123-4567</p>\n<p>Welcome to Morrow</p>\n<p>Lorem ipsum dolor</p>\n<p>$19 per bag</p>\n<p>221 Baker Street</p>\n<p>team@fake.com</p>",
  };
  const found = new Set(detectClaims(pos, own).map((f) => f.rule));
  for (const r of ["fake-review", "fake-award", "fake-phone", "template-name", "placeholder-text", "fake-price", "fake-address", "fake-email"])
    expect(found.has(r), r).toBe(true);
  const neg: Record<string, string> = {
    "b.tsx": "<p>Open daily from 7am</p>\n<p>Our roaster is in Lahore</p>\n<p>Price: $25</p>\n<p>hello@x.example</p>\nimport { x } from './morrow-thing'",
    "tokens.json": '{"colors":{"a":"#ffffff"},"x":"Morrow"}',
  };
  expect(detectClaims(neg, own)).toEqual([]);
});

test("client.json schema rejects bad input with readable messages", async () => {
  expect(clientSchema.safeParse({}).success).toBe(false);
  const bad = clientSchema.safeParse({ businessName: "A", colors: { ink: "red" }, fonts: { body: "Comic" } });
  expect(bad.success).toBe(false);
  expect(clientSchema.safeParse({ businessName: "A" }).success).toBe(true);
  await expect(generate(opts(join(scratch, "bad"), join(FIX, "client/storefront.png")))).rejects.toThrow();
});
