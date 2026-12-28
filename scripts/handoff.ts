import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { applyRegions, findTemplate } from "./extract";
import type { Report } from "./gate";

/**
 * HANDOFF.md automation (docs/SESSION-PLAYBOOK.md). Builds the entry for one
 * template from <out>/<id>/gate-report.json and writes it inside a marked
 * region `handoff-<ID>` of HANDOFF.md. Re-running replaces only that region;
 * hand-written text outside the markers is never touched, and nothing is ever
 * deleted. It reports what the gate recorded, never more: skipped checks are
 * listed as unverified, and a failing or missing report is stated as such.
 */
const norm = (p: string) => p.replace(/\\/g, "/");

export type EntryInput = {
  report: Report;
  status?: string;
  version?: string;
  name?: string;
  tests?: string;
  notes?: string[];
};

export function buildEntry(i: EntryInput): string {
  const r = i.report;
  const passed = r.steps.filter((s) => s.status === "pass").map((s) => s.name);
  const failed = r.steps.filter((s) => s.status === "fail");
  const skipped = r.steps.filter((s) => s.status === "skip");
  const title = [r.id, i.name].filter(Boolean).join(" ");
  const lines = [
    `### ${title} · gate ${r.result.toUpperCase()} (${r.mode} mode)`,
    "",
    `- Status: ${i.status ?? "unknown"}${i.version ? `, version ${i.version}` : ""}. Draft templates stay draft until the owner reviews them.`,
    `- Widths checked: ${r.widths.join(", ")} px.`,
    `- Passed: ${passed.length ? passed.join(", ") : "none"}.`,
    `- Test counts: ${i.tests ?? "not recorded (pass --tests \"<counts>\")"}.`,
  ];
  if (failed.length)
    lines.push(
      `- Failed: ${failed
        .map((s) => `${s.name}${s.items[0] ? ` (${s.items[0]})` : ""}`)
        .join("; ")}.`,
    );
  lines.push(
    `- Not verified: ${
      skipped.length
        ? skipped.map((s) => `${s.name}${s.note ? ` (${s.note})` : ""}`).join("; ")
        : "nothing skipped by the gate"
    }. Live motion review, 1920 and 2560 px composition and captures are manual unless listed above.`,
  );
  for (const n of i.notes ?? []) lines.push(`- ${n}`);
  return lines.join("\n");
}

export function isReport(x: unknown): x is Report {
  const r = x as Report;
  return (
    !!r &&
    typeof r.id === "string" &&
    (r.mode === "full" || r.mode === "lite") &&
    Array.isArray(r.widths) &&
    Array.isArray(r.steps) &&
    ["pass", "fail"].includes(r.result)
  );
}

/** Apply the entry to HANDOFF.md text. Only the marked region changes. */
export function updateHandoff(existing: string, id: string, entry: string) {
  return applyRegions(existing, { [`handoff-${id}`]: entry });
}

export function run(argv: string[]): { out: string; code: number } {
  try {
    const { values } = parseArgs({
      args: argv,
      options: {
        id: { type: "string" },
        root: { type: "string", default: "templates" },
        out: { type: "string", default: ".vault-reports" },
        file: { type: "string", default: "HANDOFF.md" },
        tests: { type: "string" },
        note: { type: "string", multiple: true },
        "dry-run": { type: "boolean", default: false },
      },
    });
    if (!values.id) return { out: "usage: npm run handoff -- --id X [--tests \"44 passed\"] [--note text] [--dry-run]", code: 2 };
    const id = values.id;
    const rp = join(values.out!, id, "gate-report.json");
    if (!existsSync(rp))
      return { out: `No gate report at ${norm(rp)}. Run: npm run gate -- --id ${id}`, code: 2 };
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(rp, "utf8"));
    } catch {
      return { out: `Gate report ${norm(rp)} is not valid JSON.`, code: 2 };
    }
    if (!isReport(parsed) || parsed.id !== id)
      return { out: `Gate report ${norm(rp)} is malformed or for another id.`, code: 2 };

    let meta: { status?: string; version?: string; name?: string } = {};
    const tdir = findDir(values.root!, id);
    if (tdir) meta = tdir;
    const entry = buildEntry({
      report: parsed,
      ...meta,
      tests: values.tests,
      notes: values.note,
    });
    if (!existsSync(values.file!))
      return { out: `${values.file} not found; refusing to create it.`, code: 2 };
    const before = readFileSync(values.file!, "utf8");
    const after = updateHandoff(before, id, entry);
    if (!values["dry-run"] && after !== before) writeFileSync(values.file!, after);
    return {
      out: `handoff ${id}: ${values["dry-run"] ? "would update" : after === before ? "unchanged" : "updated"} region handoff-${id} in ${norm(values.file!)}`,
      code: 0,
    };
  } catch (e) {
    return { out: (e as Error).message, code: 2 };
  }
}

function findDir(root: string, id: string) {
  try {
    const m = findTemplate(root, id).manifest as unknown as Record<string, string>;
    const manifest = m;
    return { status: manifest.status, version: manifest.version, name: manifest.name };
  } catch {
    return undefined;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = run(process.argv.slice(2));
  console.log(r.out);
  process.exitCode = r.code;
}
