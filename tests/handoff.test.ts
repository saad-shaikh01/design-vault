import { afterAll, expect, test } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEntry, run, updateHandoff } from "../scripts/handoff";
import type { Report } from "../scripts/gate";

const scratch = mkdtempSync(join(tmpdir(), "handoff-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const report = (over: Partial<Report> = {}): Report => ({
  id: "FIX-001",
  mode: "lite",
  widths: [390, 1440, 1920],
  result: "pass",
  steps: [
    { name: "validate", status: "pass", items: [] },
    { name: "lighthouse", status: "skip", items: [], note: "optional" },
  ],
  ...over,
});

const HAND = "# DesignVault handoff\n\nHand-written history.\n\n## Coffee\n\nKeep me.\n";

function setup(rep: unknown, handoff = HAND) {
  const dir = mkdtempSync(join(scratch, "t-"));
  mkdirSync(join(dir, "out", "FIX-001"), { recursive: true });
  mkdirSync(join(dir, "templates", "ind", "fix"), { recursive: true });
  writeFileSync(
    join(dir, "templates", "ind", "fix", "template.json"),
    JSON.stringify({ id: "FIX-001", name: "Fixture", status: "draft", version: "0.1.0" }),
  );
  if (rep !== undefined)
    writeFileSync(join(dir, "out", "FIX-001", "gate-report.json"), typeof rep === "string" ? rep : JSON.stringify(rep));
  writeFileSync(join(dir, "HANDOFF.md"), handoff);
  const args = ["--id", "FIX-001", "--root", join(dir, "templates"), "--out", join(dir, "out"), "--file", join(dir, "HANDOFF.md")];
  return { dir, args, file: join(dir, "HANDOFF.md") };
}

test("entry lists status, widths, passes, test counts and unverified items", () => {
  const e = buildEntry({ report: report(), status: "draft", version: "0.1.0", name: "Fixture", tests: "44 passed" });
  expect(e).toContain("gate PASS (lite mode)");
  expect(e).toContain("Status: draft, version 0.1.0");
  expect(e).toContain("390, 1440, 1920 px");
  expect(e).toContain("Test counts: 44 passed");
  expect(e).toContain("Not verified: lighthouse (optional)");
});

test("missing test counts are stated, not invented; failures are listed", () => {
  const e = buildEntry({
    report: report({ result: "fail", steps: [{ name: "lint", status: "fail", items: ["bad thing"] }] }),
  });
  expect(e).toContain("not recorded");
  expect(e).toContain("Failed: lint (bad thing)");
  expect(e).toContain("gate FAIL");
});

test("appends a marked region and preserves hand-written history", () => {
  const s = setup(report());
  const r = run([...s.args, "--tests", "10 passed"]);
  expect(r.code).toBe(0);
  const out = readFileSync(s.file, "utf8");
  expect(out.startsWith(HAND.trimEnd())).toBe(true);
  expect(out).toContain("<!-- vault:auto:begin handoff-FIX-001 -->");
  expect(out).toContain("FIX-001 Fixture");
  expect(out).toContain("10 passed");
});

test("re-run replaces only its region and is idempotent", () => {
  const s = setup(report());
  run(s.args);
  const first = readFileSync(s.file, "utf8");
  expect(run(s.args).out).toContain("unchanged");
  run([...s.args, "--tests", "99 passed"]);
  const out = readFileSync(s.file, "utf8");
  expect(out.match(/handoff-FIX-001 -->/g)).toHaveLength(2);
  expect(out).toContain("99 passed");
  expect(out).not.toContain("not recorded");
  expect(out.startsWith(HAND.trimEnd())).toBe(true);
  expect(first).toContain("not recorded");
});

test("text added after the region survives a re-run", () => {
  const s = setup(report());
  run(s.args);
  writeFileSync(s.file, readFileSync(s.file, "utf8") + "\n## Later\n\nManual note.\n");
  run([...s.args, "--tests", "1 passed"]);
  const out = readFileSync(s.file, "utf8");
  expect(out).toContain("Manual note.");
  expect(out).toContain("Keep me.");
});

test("dry-run writes nothing", () => {
  const s = setup(report());
  expect(run([...s.args, "--dry-run"]).out).toContain("would update");
  expect(readFileSync(s.file, "utf8")).toBe(HAND);
});

test("missing, invalid or mismatched reports fail without touching HANDOFF.md", () => {
  for (const rep of [undefined, "{nope", { id: "OTHER-1" }, report({ id: "OTHER-1" })]) {
    const s = setup(rep);
    const r = run(s.args);
    expect(r.code).toBe(2);
    expect(readFileSync(s.file, "utf8")).toBe(HAND);
  }
});

test("updateHandoff appends when absent", () => {
  expect(updateHandoff("a\n", "X", "body")).toContain("vault:auto:begin handoff-X");
});
