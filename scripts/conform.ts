import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { tokens } from "../lib/model";

/**
 * Read-only convention checker (docs/PRODUCTION-MODES.md, "Per-template convention").
 * It only reads files. It never writes, renames or deletes anything.
 */
export type Finding = { code: string; message: string; count?: number };
export type Report = { id: string; dir: string; findings: Finding[] };

const REQUIRED_TOKEN_GROUPS = ["colors", "fonts", "radius", "spacing"] as const;
const text = (p: string) => readFileSync(p, "utf8");
const json = (p: string): unknown => JSON.parse(text(p));

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)],
  );
}

export function checkTemplate(dir: string): Report {
  const f: Finding[] = [];
  const add = (code: string, message: string, count?: number) =>
    f.push({ code, message, ...(count === undefined ? {} : { count }) });
  let id = dir.split(/[\\/]/).pop() ?? dir;
  let manifest: {
    id?: string;
    pages?: { path: string; sections?: string[] }[];
    sections?: { key: string; file: string }[];
  } = {};
  try {
    manifest = json(join(dir, "template.json")) as typeof manifest;
    id = manifest.id ?? id;
  } catch {
    add("manifest.unreadable", "template.json missing or not valid JSON");
  }

  // tokens.json: single source of truth
  const tp = join(dir, "tokens.json");
  if (!existsSync(tp)) add("tokens.missing", "tokens.json not found");
  else {
    try {
      const raw = json(tp) as Record<string, unknown>;
      const parsed = tokens.safeParse(raw);
      if (!parsed.success)
        add("tokens.invalid", "tokens.json fails the token schema");
      for (const g of REQUIRED_TOKEN_GROUPS)
        if (!raw[g] || Object.keys(raw[g] as object).length === 0)
          add("tokens.group-missing", `tokens.json has no "${g}" group`);
    } catch {
      add("tokens.invalid", "tokens.json is not valid JSON");
    }
  }

  // CSS and TSX should read tokens as variables, not hold hex literals
  const hex = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![\w-])/g;
  let literals = 0;
  const files = new Set<string>();
  for (const p of walk(dir)) {
    if (!/\.(css|tsx)$/.test(p)) continue;
    const n = (text(p).match(hex) ?? []).length;
    if (n) {
      literals += n;
      files.add(p);
    }
  }
  if (literals)
    add(
      "css.hardcoded-colors",
      `${literals} hex colour literals in ${files.size} css/tsx files (use token variables)`,
      literals,
    );

  // sections: one file per section, in sections/
  const secs = manifest.sections ?? [];
  const seen = new Map<string, string>();
  for (const s of secs) {
    if (!existsSync(join(dir, s.file)))
      add("sections.file-missing", `${s.key}: ${s.file} does not exist`);
    if (!/^sections\//.test(s.file))
      add("sections.outside-dir", `${s.key}: ${s.file} is not under sections/`);
    const other = seen.get(s.file);
    if (other)
      add("sections.shared-file", `${s.key} and ${other} share ${s.file}`);
    seen.set(s.file, s.key);
  }
  const home = manifest.pages?.find((p) => p.path === "/");
  if (home && !(home.sections ?? []).length)
    add("sections.home-empty", "homepage lists no sections");
  const secFiles = walk(join(dir, "sections"));
  if (!secFiles.length) add("sections.dir-missing", "no sections/ directory");

  // copy lives in data/
  const dataDir = join(dir, "data");
  const hasDir = existsSync(dataDir) && statSync(dataDir).isDirectory();
  if (!hasDir)
    add(
      "data.dir-missing",
      existsSync(join(dir, "data.ts"))
        ? "copy lives in data.ts, expected a data/ directory"
        : "no data/ directory",
    );
  const longCopy = /(["'`])[^"'`\n]{50,}\1/g;
  let inline = 0;
  for (const p of secFiles.filter((x) => x.endsWith(".tsx")))
    inline += (text(p).match(longCopy) ?? []).length;
  if (inline)
    add(
      "data.inline-copy",
      `${inline} string literals of 50+ characters inside sections/ (move copy to data/)`,
      inline,
    );

  // assets.json: every asset with size and alt text
  const ap = join(dir, "assets.json");
  if (!existsSync(ap)) add("assets.missing", "assets.json not found");
  else {
    try {
      const list = json(ap);
      if (!Array.isArray(list))
        add("assets.invalid", "assets.json is not an array");
      else {
        const noSize = list.filter(
          (a) => typeof a?.size !== "number" || a.size < 0,
        ).length;
        const noAlt = list.filter(
          (a) => typeof a?.alt !== "string" || !a.alt.trim(),
        ).length;
        if (noSize)
          add(
            "assets.size-missing",
            `${noSize}/${list.length} entries lack size`,
            noSize,
          );
        if (noAlt)
          add(
            "assets.alt-missing",
            `${noAlt}/${list.length} entries lack alt text`,
            noAlt,
          );
      }
    } catch {
      add("assets.invalid", "assets.json is not valid JSON");
    }
  }
  return { id, dir, findings: f };
}

export function listTemplates(root = "templates"): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((i) =>
      readdirSync(join(root, i.name), { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => join(root, i.name, d.name)),
    )
    .filter((d) => existsSync(join(d, "template.json")))
    .sort();
}

export function run(argv: string[], root = "templates") {
  const { values } = parseArgs({
    args: argv,
    options: {
      id: { type: "string" },
      all: { type: "boolean" },
      root: { type: "string" },
    },
  });
  const base = values.root ?? root;
  if (!values.id && !values.all)
    return { out: "Usage: npm run conform -- --id X | --all", code: 2 };
  const reports = listTemplates(base)
    .map(checkTemplate)
    .filter((r) => values.all || r.id === values.id);
  if (!reports.length)
    return { out: `No template matches ${values.id}`, code: 2 };
  const lines = reports.map((r) =>
    values.all
      ? `${r.id}  ${relative(base, r.dir).replace(/\\/g, "/")}  ${r.findings.length} deviations`
      : [
          `${r.id}  ${r.findings.length} deviations`,
          ...r.findings.map((x) => `  ${x.code}: ${x.message}`),
        ].join("\n"),
  );
  if (values.all)
    lines.push(
      `Total: ${reports.reduce((n, r) => n + r.findings.length, 0)} deviations in ${reports.length} templates (read-only)`,
    );
  return { out: lines.join("\n"), code: 0 };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const r = run(process.argv.slice(2));
  console.log(r.out);
  process.exitCode = r.code;
}
