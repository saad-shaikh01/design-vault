import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { listTemplates } from "./conform";

/**
 * Extraction scripts (docs/PRODUCTION-MODES.md, "Extraction scripts").
 * tokens / assets / docs write only machine-owned data: tokens.json keys that
 * do not exist yet, measured fields in assets.json, and marked regions inside
 * DESIGN.md and MOTION.md. Hand-written content is never replaced.
 * Full detail goes to a report file; stdout stays short.
 */
export type Opts = {
  id: string;
  root: string;
  pub: string;
  out: string;
  dryRun: boolean;
  maxImageKb: number;
  maxVideoMb: number;
};
export type Result = { lines: string[]; report: unknown; changed: string[] };

const IMG = /\.(png|jpe?g|webp|avif|gif|svg)$/i;
const VID = /\.(mp4|webm|mov|m4v)$/i;
const text = (p: string) => readFileSync(p, "utf8");
const norm = (p: string) => p.replace(/\\/g, "/");

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((d) =>
      d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)],
    )
    .sort();
}

export function findTemplate(root: string, id: string) {
  for (const dir of listTemplates(root)) {
    try {
      const m = JSON.parse(text(join(dir, "template.json")));
      if (m.id === id) return { dir, manifest: m as Manifest };
    } catch {
      /* unreadable manifest is conform's concern */
    }
  }
  throw new Error(`No template with id ${id} under ${root}`);
}
type Manifest = {
  id: string;
  name?: string;
  industry?: string;
  niche?: string;
  pages?: { path: string; file?: string; sections?: string[] }[];
  sections?: { key: string; type?: string; file: string }[];
};

/** Write only when content differs. Returns true when a write was needed. */
function put(path: string, body: string, dryRun: boolean, force = false) {
  const old = existsSync(path) ? text(path) : null;
  if (old === body) return false;
  if (!dryRun || force) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
  }
  return true;
}
function writeReport(o: Opts, name: string, report: unknown) {
  const p = join(o.out, o.id, `${name}-report.json`);
  put(p, JSON.stringify(report, null, 2) + "\n", false, true);
  return norm(p);
}

// ---------- marked regions ----------
const begin = (n: string) => `<!-- vault:auto:begin ${n} -->`;
const end = (n: string) => `<!-- vault:auto:end ${n} -->`;
export const region = (n: string, body: string) =>
  `${begin(n)}\n${body.trim()}\n${end(n)}`;
/**
 * Replace the inside of existing marked regions; append regions the file does
 * not have yet. Everything outside the markers is returned untouched.
 */
export function applyRegions(
  existing: string,
  regions: Record<string, string>,
) {
  let out = existing;
  for (const [n, body] of Object.entries(regions)) {
    const a = out.indexOf(begin(n));
    const b = out.indexOf(end(n));
    if (a >= 0 && b > a)
      out = out.slice(0, a) + region(n, body) + out.slice(b + end(n).length);
    else out = out.replace(/\s*$/, "\n\n") + region(n, body) + "\n";
  }
  return out;
}

// ---------- tokens ----------
const GROUPS: [RegExp, string, boolean][] = [
  [/^--colou?rs?-(.+)$/, "colors", true],
  [/^--font-(.+)$/, "fonts", true],
  [/^--radius-(.+)$/, "radius", true],
  [/^--(?:spacing|space)-(.+)$/, "spacing", true],
  [/^--breakpoint-(.+)$/, "breakpoints", true],
  [/^--text-(.+)$/, "typography", true],
  [/^--((?:ease|duration|motion)-.+)$/, "motion", true],
];
const KEY = /^[a-z][a-z0-9-]*$/;
const VALUE = /^[a-zA-Z0-9.,% ()/-]+$/;
const HEX = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;

function stripComments(css: string) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}
export function expandHex(h: string) {
  h = h.toLowerCase();
  return h.length === 4 ? "#" + [...h.slice(1)].map((c) => c + c).join("") : h;
}
function lum(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    .map((v) => v / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
}
export function contrast(a: string, b: string) {
  const [x, y] = [lum(expandHex(a)), lum(expandHex(b))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

type Token = { group: string; key: string; value: string; source: string };
type Pair = { selector: string; fg: string; bg: string; file: string };

export function tokensRun(o: Opts, dir: string): Result {
  const files = walk(dir).filter((p) => /\.css$/.test(p));
  const decls = new Map<string, { value: string; source: string }>();
  const found: Token[] = [];
  const skipped: { name: string; value: string; reason: string }[] = [];
  const pairs: Pair[] = [];
  const literals = new Map<string, number>();

  for (const f of files) {
    const rel = norm(relative(dir, f));
    const css = stripComments(text(f));
    for (const m of css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) {
      const name = m[1];
      const raw = m[2].trim();
      if (!decls.has(name)) decls.set(name, { value: raw, source: rel });
      for (const [re, group] of GROUPS) {
        const g = name.match(re);
        if (!g) continue;
        const value = raw.replace(/["']/g, "");
        const key = g[1].toLowerCase();
        const ok =
          KEY.test(key) &&
          (group === "colors"
            ? /^#[\da-f]{6}$/i.test(value)
            : VALUE.test(value));
        if (ok) found.push({ group, key, value, source: rel });
        else
          skipped.push({
            name,
            value: raw,
            reason:
              group === "colors" && !HEX.test(value)
                ? "not a 6-digit hex colour"
                : "value or key not allowed by the token schema",
          });
        break;
      }
    }
    for (const b of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = b[1].trim();
      if (selector.startsWith("@")) continue;
      const body = b[2];
      const first = (re: RegExp) => body.match(re)?.[1]?.trim();
      const fg = first(/(?:^|[;\s])color\s*:\s*([^;]+)/);
      const bg = first(/(?:^|[;\s])background(?:-color)?\s*:\s*([^;]+)/);
      if (fg && bg) pairs.push({ selector, fg, bg, file: rel });
    }
    for (const m of css
      .replace(/--[\w-]+\s*:[^;}]+/g, "")
      .matchAll(/#[\da-f]{6}\b|#[\da-f]{3}\b(?![\w-])/gi)) {
      const h = expandHex(m[0]);
      literals.set(h, (literals.get(h) ?? 0) + 1);
    }
  }

  // existing tokens.json is the source of truth: only add keys it lacks
  const tp = join(dir, "tokens.json");
  const current: Record<string, Record<string, string>> = existsSync(tp)
    ? JSON.parse(text(tp))
    : {};
  const next: Record<string, Record<string, string>> = structuredClone(current);
  const added: string[] = [];
  const drift: string[] = [];
  for (const t of found) {
    const have = next[t.group]?.[t.key];
    if (have === undefined) {
      (next[t.group] ??= {})[t.key] = t.value;
      added.push(`${t.group}.${t.key}`);
    } else if (have.toLowerCase() !== t.value.toLowerCase())
      drift.push(
        `${t.group}.${t.key}: tokens.json ${have} vs ${t.source} ${t.value}`,
      );
  }

  // resolve var() through css declarations and tokens.json (--group-key)
  const known = new Map<string, string>();
  for (const [g, vals] of Object.entries(next))
    for (const [k, v] of Object.entries(vals)) known.set(`--${g}-${k}`, v);
  for (const [n, d] of decls) known.set(n, d.value);
  const toHex = (v: string, depth = 0): string | null => {
    v = v.trim();
    if (HEX.test(v)) return expandHex(v);
    const m = v.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)$/);
    if (!m || depth > 5) return null;
    const hit = known.get(m[1]) ?? m[2];
    return hit ? toHex(hit, depth + 1) : null;
  };
  const checked: {
    selector: string;
    file: string;
    fg: string;
    bg: string;
    ratio: number;
    pass: boolean;
  }[] = [];
  for (const p of pairs) {
    const fg = toHex(p.fg);
    const bg = toHex(p.bg);
    if (!fg || !bg) continue;
    const ratio = Math.round(contrast(fg, bg) * 100) / 100;
    checked.push({
      selector: p.selector,
      file: p.file,
      fg,
      bg,
      ratio,
      pass: ratio >= 4.5,
    });
  }
  const failures = checked.filter((c) => !c.pass);

  const changed: string[] = [];
  if (added.length || !existsSync(tp)) {
    if (put(tp, JSON.stringify(next, null, 2) + "\n", o.dryRun))
      changed.push("tokens.json");
  }
  const tokenHexes = new Map<string, string>();
  for (const [k, v] of Object.entries(next.colors ?? {}))
    tokenHexes.set(v.toLowerCase(), k);
  const unmapped = [...literals]
    .map(([hex, count]) => ({ hex, count, token: tokenHexes.get(hex) ?? null }))
    .sort((a, b) => b.count - a.count || a.hex.localeCompare(b.hex));

  const report = {
    id: o.id,
    added,
    drift,
    skipped,
    contrast: { checked: checked.length, failures, all: checked },
    literals: unmapped,
  };
  const lines = [
    `tokens ${o.id}: ${added.length} added, ${drift.length} drift, ${skipped.length} skipped, contrast ${failures.length}/${checked.length} fail${o.dryRun ? " (dry-run)" : ""}`,
    ...failures
      .slice(0, 5)
      .map(
        (c) =>
          `  FAIL ${c.selector} ${c.fg} on ${c.bg} = ${c.ratio}:1 (${c.file})`,
      ),
    ...(failures.length > 5 ? [`  ...${failures.length - 5} more`] : []),
    ...drift.slice(0, 3).map((d) => `  drift ${d}`),
    `  ${o.dryRun ? "would write" : "wrote"}: ${changed.join(", ") || "nothing"}`,
  ];
  lines.push(`  detail: ${writeReport(o, "tokens", report)}`);
  return { lines, report, changed };
}

// ---------- assets ----------
type AssetEntry = Record<string, unknown> & { path: string };

export async function assetsRun(o: Opts, dir: string): Promise<Result> {
  const assetDir = join(o.pub, o.id);
  const files = walk(assetDir).filter((p) => IMG.test(p) || VID.test(p));
  const ap = join(dir, "assets.json");
  const list: AssetEntry[] = existsSync(ap) ? JSON.parse(text(ap)) : [];
  const sources = walk(dir)
    .filter(
      (p) => /\.(tsx?|css|json|mjs|js)$/.test(p) && !p.endsWith("assets.json"),
    )
    .map((p) => text(p))
    .join("\n");

  const rows: Record<string, unknown>[] = [];
  const oversized: string[] = [];
  const unused: string[] = [];
  for (const f of files) {
    const path = norm(relative(assetDir, f));
    const size = statSync(f).size;
    const isImg = IMG.test(f);
    const row: Record<string, unknown> = {
      path,
      size,
      format: f.split(".").pop()!.toLowerCase().replace("jpeg", "jpg"),
    };
    if (isImg && !/\.svg$/i.test(f)) {
      try {
        const m = await sharp(f).metadata();
        row.width = m.width;
        row.height = m.height;
      } catch {
        row.unreadable = true;
      }
    }
    if (
      (isImg && size > o.maxImageKb * 1024) ||
      (!isImg && size > o.maxVideoMb * 1024 * 1024)
    )
      oversized.push(path);
    const name = path.split("/").pop()!;
    const stem = name.replace(/\.[^.]+$/, "");
    // heuristic: a file counts as used when its path, name or stem appears in source
    if (
      !sources.includes(path) &&
      !sources.includes(name) &&
      !new RegExp(
        `(?<![\\w-])${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`,
      ).test(sources)
    )
      unused.push(path);
    rows.push(row);
  }

  // merge measured fields into assets.json; hand-written fields are kept
  const byPath = new Map(list.map((e) => [e.path, e]));
  const next: AssetEntry[] = list.map((e) => ({ ...e }));
  for (const r of rows) {
    const e = next.find((x) => x.path === r.path);
    if (e) Object.assign(e, r);
    else next.push(r as AssetEntry);
  }
  const mediaOnDisk = new Set(rows.map((r) => r.path));
  const missingFiles = list
    .map((e) => e.path)
    .filter((p) => (IMG.test(p) || VID.test(p)) && !mediaOnDisk.has(p));

  const tsx = walk(dir).filter((p) => /\.tsx$/.test(p));
  const missingAlt: string[] = [];
  for (const p of tsx)
    for (const m of text(p).matchAll(/<(img|Image|video)\b([^>]*)>/g))
      if (m[1] !== "video" && !/\balt\s*=/.test(m[2]))
        missingAlt.push(norm(relative(dir, p)) + ": <" + m[1] + ">");
  const entryNoAlt = next
    .filter(
      (e) => IMG.test(e.path) && !(typeof e.alt === "string" && e.alt.trim()),
    )
    .map((e) => e.path);

  const changed: string[] = [];
  if (rows.length && put(ap, JSON.stringify(next, null, 2) + "\n", o.dryRun))
    changed.push("assets.json");
  const report = {
    id: o.id,
    files: rows,
    oversized,
    unused,
    missingAltInSource: missingAlt,
    entriesWithoutAlt: entryNoAlt,
    listedButMissing: missingFiles,
    unlisted: rows
      .filter((r) => !byPath.has(r.path as string))
      .map((r) => r.path),
    limits: { maxImageKb: o.maxImageKb, maxVideoMb: o.maxVideoMb },
  };
  const lines = [
    `assets ${o.id}: ${rows.length} files, ${oversized.length} oversized, ${unused.length} unused, ${missingAlt.length} img without alt, ${entryNoAlt.length} entries without alt${o.dryRun ? " (dry-run)" : ""}`,
    ...oversized.slice(0, 3).map((p) => `  oversized ${p}`),
    ...unused.slice(0, 3).map((p) => `  unused ${p}`),
    ...missingFiles.slice(0, 3).map((p) => `  listed but missing ${p}`),
    `  ${o.dryRun ? "would write" : "wrote"}: ${changed.join(", ") || "nothing"}`,
    `  detail: ${writeReport(o, "assets", report)}`,
  ];
  return { lines, report, changed };
}

// ---------- docs ----------
const TODO = (what: string) => `TODO(owner/agent): ${what}`;
const cell = (s: unknown) => String(s ?? "").replace(/\|/g, "\\|");

export function docsRun(o: Opts, dir: string, m: Manifest): Result {
  const tp = join(dir, "tokens.json");
  const tokens: Record<string, Record<string, string>> = existsSync(tp)
    ? JSON.parse(text(tp))
    : {};
  const ap = join(dir, "assets.json");
  const assets: AssetEntry[] = existsSync(ap) ? JSON.parse(text(ap)) : [];
  const sectionFile = new Map((m.sections ?? []).map((s) => [s.key, s.file]));

  const routes = [
    "| Route | Page file | Sections |",
    "|---|---|---|",
    ...(m.pages ?? []).map(
      (p) =>
        `| \`${p.path}\` | \`${cell(p.file)}\` | ${(p.sections ?? []).map((k) => `${k} (\`${sectionFile.get(k) ?? "?"}\`)`).join(", ") || "none"} |`,
    ),
  ].join("\n");
  const tokenTable = Object.keys(tokens).length
    ? [
        "| Group | Name | Value |",
        "|---|---|---|",
        ...Object.entries(tokens).flatMap(([g, v]) =>
          Object.entries(v).map(([k, x]) => `| ${g} | ${k} | \`${cell(x)}\` |`),
        ),
      ].join("\n")
    : "No tokens.json found.";
  const assetTable = assets.length
    ? [
        "| Asset | License | Origin | Alt |",
        "|---|---|---|---|",
        ...assets.map(
          (a) =>
            `| ${cell(a.path)} | ${cell(a.license) || "TODO(owner/agent)"} | ${cell(a.origin) || "TODO(owner/agent)"} | ${a.alt ? "yes" : "no"} |`,
        ),
      ].join("\n")
    : "No assets.json found.";

  const animFiles = walk(join(dir, "animations")).filter((p) =>
    /\.(tsx?|mjs|js|css)$/.test(p),
  );
  const timeline = animFiles.length
    ? [
        "| File | Lines | Exports |",
        "|---|---|---|",
        ...animFiles.map((p) => {
          const src = text(p);
          const names = [
            ...src.matchAll(/export\s+(?:const|function|class)\s+(\w+)/g),
          ].map((x) => x[1]);
          return `| \`${norm(relative(dir, p))}\` | ${src.split("\n").length} | ${names.join(", ") || "none"} |`;
        }),
      ].join("\n")
    : "No files under animations/.";
  const srcs = walk(dir).filter((p) => /\.(css|tsx?)$/.test(p));
  const count = (re: RegExp) =>
    srcs.reduce((n, p) => n + (text(p).match(re) ?? []).length, 0);
  const motionFacts = [
    `- \`@keyframes\` rules: ${count(/@keyframes\b/g)}`,
    `- \`transition\` declarations: ${count(/\btransition\s*:/g)}`,
    `- \`prefers-reduced-motion\` references: ${count(/prefers-reduced-motion/g)}`,
  ].join("\n");

  const title = m.name ?? o.id;
  const design = {
    routes,
    tokens: tokenTable,
    assets: assetTable,
  };
  const motion = { timeline, facts: motionFacts };
  const designSkeleton =
    `# ${title}\n\n` +
    `${TODO("one paragraph: buyer, market, business model, customer objection, primary action")}\n\n` +
    `## Research\n\n${TODO('URLs, what was observed, access limits, decisions that follow. Write "Research: none (owner decision)" when the owner set research: none. Never infer licensing from a reference.')}\n\n` +
    `## Structure\n\n${region("routes", design.routes)}\n\n${TODO("map each page and section to a customer question, evidence or action")}\n\n` +
    `## Comparison with the closest vault entries\n\n${TODO("structural differences in navigation, composition, internal pages and interaction")}\n\n` +
    `## Tokens\n\n${region("tokens", design.tokens)}\n\n${TODO("rationale for palette, type and spacing")}\n\n` +
    `## Assets and licensing\n\n${region("assets", design.assets)}\n\n${TODO("licensing and provenance for every asset marked TODO above")}\n\n` +
    `## Interaction and rights\n\n${TODO("controls, dropdowns, keyboard and pointer behaviour, fictional content statement")}\n`;
  const motionSkeleton =
    `# ${title} / motion\n\n` +
    `${TODO("purpose of each motion, observed versus proposed interactions")}\n\n` +
    `## Timeline files\n\n${region("timeline", motion.timeline)}\n\n` +
    `## Measured facts\n\n${region("facts", motion.facts)}\n\n` +
    `## Reduced motion\n\n${TODO("what changes under prefers-reduced-motion")}\n\n` +
    `## Verification\n\n${TODO("browser, widths, normal and reduced motion actually checked; list what stays untested")}\n`;

  const changed: string[] = [];
  const write = (
    name: string,
    skeleton: string,
    regions: Record<string, string>,
  ) => {
    const p = join(dir, name);
    const body = existsSync(p) ? applyRegions(text(p), regions) : skeleton;
    if (put(p, body, o.dryRun)) changed.push(name);
    return body;
  };
  const dBody = write("DESIGN.md", designSkeleton, design);
  const mBody = write("MOTION.md", motionSkeleton, motion);
  const todos = (dBody + mBody).split("TODO(owner/agent)").length - 1;
  const report = {
    id: o.id,
    changed,
    todos,
    routes: m.pages?.length ?? 0,
    tokens: Object.values(tokens).reduce(
      (n, g) => n + Object.keys(g).length,
      0,
    ),
    assets: assets.length,
    animationFiles: animFiles.length,
  };
  const lines = [
    `docs ${o.id}: ${todos} TODO(owner/agent) markers remain${o.dryRun ? " (dry-run)" : ""}`,
    `  ${o.dryRun ? "would write" : "wrote"}: ${changed.join(", ") || "nothing"}`,
    `  detail: ${writeReport(o, "docs", report)}`,
  ];
  return { lines, report, changed };
}

// ---------- cli ----------
export async function run(
  cmd: string,
  argv: string[],
): Promise<{ out: string; code: number }> {
  const { values } = parseArgs({
    args: argv,
    options: {
      id: { type: "string" },
      root: { type: "string", default: "templates" },
      public: { type: "string", default: "public/templates" },
      out: { type: "string", default: ".vault-reports" },
      "dry-run": { type: "boolean", default: false },
      "max-image-kb": { type: "string", default: "500" },
      "max-video-mb": { type: "string", default: "8" },
    },
  });
  if (!values.id)
    return { out: `Usage: npm run ${cmd} -- --id X [--dry-run]`, code: 2 };
  const o: Opts = {
    id: values.id,
    root: values.root!,
    pub: values.public!,
    out: values.out!,
    dryRun: values["dry-run"]!,
    maxImageKb: Number(values["max-image-kb"]),
    maxVideoMb: Number(values["max-video-mb"]),
  };
  try {
    const { dir, manifest } = findTemplate(o.root, o.id);
    const r =
      cmd === "tokens"
        ? tokensRun(o, dir)
        : cmd === "assets"
          ? await assetsRun(o, dir)
          : docsRun(o, dir, manifest);
    return { out: r.lines.join("\n"), code: 0 };
  } catch (e) {
    return { out: (e as Error).message, code: 2 };
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  run(process.argv[2] ?? "", process.argv.slice(3)).then((r) => {
    console.log(r.out);
    process.exitCode = r.code;
  });
}
