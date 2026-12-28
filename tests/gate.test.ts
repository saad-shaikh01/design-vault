import { afterAll, beforeAll, expect, test } from "vitest";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MAX_LINES,
  browserStep,
  commandStep,
  failureItems,
  format,
  judge,
  launchBrowser,
  run,
  runSteps,
  type Exec,
  type Step,
} from "../scripts/gate";

const scratch = mkdtempSync(join(tmpdir(), "gate-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const ok: Step = { name: "x", run: () => ({ status: "pass", items: [] }) };
const names = ["validate", "conform", "contrast", "lint", "types", "tests", "overflow+motion"];

test("passing run prints under 15 lines and notes unverified checks", async () => {
  const steps = names.map((n) => ({ ...ok, name: n }));
  steps.push({ name: "lighthouse", run: () => ({ status: "skip", items: [], note: "optional" }) });
  const r = await runSteps("FIX-001", "full", steps);
  const out = format(r, ".vault-reports/FIX-001/gate-report.json");
  expect(r.result).toBe("pass");
  expect(out.split("\n").length).toBeLessThan(15);
  expect(out).toContain("not verified: lighthouse");
  expect(out).toContain("gate-report.json");
});

test("broken checks fail with readable, bounded output", async () => {
  const exec: Exec = (cmd) =>
    cmd.includes("eslint")
      ? { code: 1, output: "a.tsx\n  3:1  error  'x' is defined but never used\n" + "noise\n".repeat(50) }
      : { code: 0, output: "" };
  const many: Step = {
    name: "conform",
    run: () => ({ status: "fail", items: Array.from({ length: 80 }, (_, i) => `code${i}: bad`) }),
  };
  const steps = [commandStep("lint", "npx eslint t", exec), many, ...names.slice(0, 6).map((n) => ({ ...ok, name: n }))];
  const r = await runSteps("FIX-001", "lite", steps);
  const out = format(r, "r.json");
  expect(r.result).toBe("fail");
  expect(out).toContain("FAIL lint");
  expect(out).toContain("'x' is defined but never used");
  expect(out).toContain("...77 more in report");
  expect(out.split("\n").length).toBeLessThanOrEqual(MAX_LINES);
  expect(r.steps[1].items).toHaveLength(80); // full detail kept for the report
});

test("a throwing step fails instead of crashing, fail-fast stops", async () => {
  const boom: Step = { name: "b", run: () => { throw new Error("kaput"); } };
  const r = await runSteps("X", "full", [boom, ok], true);
  expect(r.steps).toHaveLength(1);
  expect(r.steps[0].items[0]).toBe("kaput");
});

test("long output is truncated to MAX_LINES", async () => {
  const steps = Array.from({ length: 40 }, (_, i) => ({ ...ok, name: "s" + i }));
  const out = format(await runSteps("X", "full", steps), "r.json");
  expect(out.split("\n").length).toBeLessThanOrEqual(MAX_LINES);
  expect(out).toContain("report: r.json");
});

test("failureItems prefers error lines and trims long ones", () => {
  expect(failureItems("ok\nfine\nTypeError: boom\n")).toEqual(["TypeError: boom"]);
  expect(failureItems("a\nb\nc\nd\n")).toEqual(["b", "c", "d"].slice(-3));
  expect(failureItems("error " + "x".repeat(400))[0].length).toBeLessThanOrEqual(150);
});

test("judge flags overflow and reduced-motion animation only", () => {
  const f = { scrollWidth: 500, clientWidth: 390, widest: "div.wide", running: [] as string[] };
  expect(judge(f, "normal")).toContain("overflow 500>390 at div.wide");
  const g = { scrollWidth: 390, clientWidth: 390, widest: "", running: ["spin"] };
  expect(judge(g, "normal")).toBeNull();
  expect(judge(g, "reduced")).toContain("spin");
});

test("browser step is not verified without a url", async () => {
  const r = await browserStep({ paths: [""], widths: [390], outDir: scratch, shots: false, open: launchBrowser }).run();
  expect(r.status).toBe("skip");
});

test("browser step reports unavailable browser as skip", async () => {
  const r = await browserStep({ base: "http://x", paths: [""], widths: [390], outDir: scratch, shots: false, open: async () => { throw new Error("no chromium"); } }).run();
  expect(r.status).toBe("skip");
});

let server: Server;
let base = "";
beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html");
    const bad = req.url?.includes("bad");
    res.end(
      `<!doctype html><meta name=viewport content="width=device-width"><style>
      body{margin:0}.spin{width:20px;height:20px;background:red;animation:s 1s linear infinite}
      @media (prefers-reduced-motion:reduce){.spin{animation:none}}
      @keyframes s{to{transform:rotate(1turn)}}
      ${bad ? ".wide{width:3000px;height:10px;background:#000}" : ""}</style>
      <main><div class=spin></div>${bad ? "<div class=wide></div>" : ""}</main>`,
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + (server.address() as { port: number }).port;
});
afterAll(() => server?.close());

test("real browser: clean page passes, overflowing page fails, screenshot saved", async () => {
  let open = launchBrowser;
  try {
    await (await launchBrowser()).close();
  } catch {
    open = async () => { throw new Error("skip"); };
  }
  const step = (path: string, shots = false) =>
    browserStep({ base, paths: [path], widths: [390, 1440], outDir: join(scratch, "o"), shots, open }).run();
  const good = await step("/good", true);
  if (good.status === "skip") return; // no Chromium on this machine: reported as not verified
  expect(good.status).toBe("pass");
  expect(existsSync(join(scratch, "o/shots/good-390-normal.png"))).toBe(true);
  const bad = await step("/bad");
  expect(bad.status).toBe("fail");
  expect(bad.items[0]).toMatch(/\/bad @390 normal: horizontal overflow/);
}, 60000);

test("run(): usage and unknown id are exit code 2", async () => {
  expect((await run([])).code).toBe(2);
  expect((await run(["--id", "NOPE", "--root", join(scratch, "none")])).code).toBe(2);
});

test("run(): real fixture template, stubbed commands, report written outside the template", async () => {
  const work = join(scratch, "tpl");
  cpSync(join(__dirname, "fixtures/extract/input"), work, { recursive: true });
  const before = readFileSync(join(work, "templates/demo/fixture/template.json"), "utf8");
  const exec: Exec = () => ({ code: 0, output: "" });
  const r = await run(
    ["--id", "FIX-001", "--root", join(work, "templates"), "--public", join(work, "public/templates"), "--out", join(work, "reports")],
    exec,
  );
  expect(r.out.split("\n").length).toBeLessThanOrEqual(MAX_LINES);
  expect(r.out).toContain("not verified: overflow+motion, lighthouse");
  const rep = JSON.parse(readFileSync(join(work, "reports/FIX-001/gate-report.json"), "utf8"));
  expect(rep.steps.map((s: { name: string }) => s.name)).toEqual([...names.slice(0, 6), "overflow+motion", "lighthouse"]);
  expect(readFileSync(join(work, "templates/demo/fixture/template.json"), "utf8")).toBe(before);
  expect(existsSync(join(work, "templates/demo/fixture/gate-report.json"))).toBe(false);
});
