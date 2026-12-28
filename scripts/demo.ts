import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { z } from "zod";
import sharp from "sharp";
import { findTemplate } from "./extract";

/**
 * Retheme and demo generator (docs/studio-v3/PLAN.md, T3; feeds Studio P11).
 * Tooling only, lite mode, client demos only. It READS a template and WRITES a
 * separate output directory (never templates/, public/, app/, registry/).
 * Steps: validate client.json, copy the template, apply colour/font tokens,
 * apply copy, swap images, scan for leftover fictional claims (fails if any),
 * then write a standalone Next project. `--build` additionally runs
 * npm install and next build in the output. Full detail goes to demo-report.json.
 */
const norm = (p: string) => p.replace(/\\/g, "/");
const text = (p: string) => readFileSync(p, "utf8");

/** Vetted font stacks. Self-hosted/licensed fonts are never fetched at build. */
export const FONT_CHOICES = {
  "system-sans": "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  "system-serif": "Georgia, 'Times New Roman', serif",
  "system-mono": "ui-monospace, 'SFMono-Regular', Menlo, monospace",
  "humanist-sans": "'Trebuchet MS', 'Segoe UI', Verdana, sans-serif",
  "geometric-sans": "'Century Gothic', 'Avenir Next', Futura, Arial, sans-serif",
  "editorial-serif": "'Palatino Linotype', Palatino, 'Book Antiqua', serif",
} as const;
export type FontChoice = keyof typeof FONT_CHOICES;

const hex = z.string().regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "hex colour such as #aa3322");
const fontKey = z.enum(Object.keys(FONT_CHOICES) as [FontChoice, ...FontChoice[]]);

export const clientSchema = z.object({
  businessName: z.string().min(1),
  tagline: z.string().default(""),
  logo: z.string().optional(),
  colors: z.record(z.string(), hex).default({}),
  fonts: z.record(z.string(), fontKey).default({}),
  services: z
    .array(z.object({ name: z.string().min(1), description: z.string().default(""), price: z.string().optional() }))
    .default([]),
  contact: z
    .object({
      phone: z.string().optional(),
      email: z.string().optional(),
      address: z.string().optional(),
      hours: z.string().optional(),
    })
    .default({}),
  images: z
    .array(z.object({ replace: z.string().min(1), file: z.string().min(1), alt: z.string().min(1) }))
    .default([]),
  /** Exact-string copy swaps, applied to the copied template's text files. */
  copy: z.record(z.string(), z.string()).default({}),
  language: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/).default("en"),
});
export type Client = z.infer<typeof clientSchema>;

export type Finding = { rule: string; file: string; line: number; text: string };

const SCAN = /\.(tsx?|css|json|md)$/;
const SKIP_SCAN = /(^|\/)(tokens|assets|template|client-data|demo-report)\.json$|(^|\/)(DESIGN|MOTION)\.md$/;

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]))
    .sort();
}

/**
 * Leftover fictional claims. `ownedValues` are strings the client supplied
 * (prices, phone, email, address); a match containing one of them is allowed.
 * `templateNames` are the source template's name and id.
 */
export function detectClaims(
  files: Record<string, string>,
  opts: { templateNames: string[]; ownedValues: string[] },
): Finding[] {
  const out: Finding[] = [];
  const owned = opts.ownedValues.map((v) => v.toLowerCase()).filter(Boolean);
  const rules: [string, RegExp][] = [
    ["fake-review", /(★|⭐|\b\d(?:\.\d)?\s*\/\s*5\b|\b\d(?:\.\d)?\s*stars?\b|\btestimonials?\b|\bverified (?:buyer|review|customer)\b|\b[\d,]{2,}\+?\s+(?:reviews|ratings|happy customers)\b)/i],
    ["fake-award", /\b(award[- ]winning|winner of|best of \w+|voted (?:best|#?1)|as seen (?:in|on)|featured in)\b/i],
    ["fake-price", /[$€£]\s?\d[\d,]*(?:\.\d{2})?/],
    ["fake-address", /\b\d{1,5}\s+[A-Z][\w.]*(?:\s+[A-Z][\w.]*){0,2}\s+(?:Street|St|Avenue|Ave|Road|Rd|Lane|Ln|Boulevard|Blvd|Drive|Dr|Way)\b\.?/],
    ["fake-phone", /\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b|\+\d{1,3}[\s.-]?\d[\d\s.-]{7,}/],
    ["fake-email", /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/],
    ["placeholder-text", /\blorem ipsum\b|\bplaceholder\b/i],
  ];
  const names = opts.templateNames.filter(Boolean).map((n) => n.toLowerCase());
  for (const [file, body] of Object.entries(files)) {
    if (SKIP_SCAN.test(norm(file))) continue;
    body.split(/\r?\n/).forEach((line, i) => {
      const lower = line.toLowerCase();
      const push = (rule: string) =>
        out.push({ rule, file: norm(file), line: i + 1, text: line.trim().slice(0, 120) });
      for (const [rule, re] of rules) {
        const m = line.match(re);
        if (!m) continue;
        if (owned.some((v) => m[0].toLowerCase().includes(v) || v.includes(m[0].toLowerCase()))) continue;
        push(rule);
      }
      for (const n of names) {
        // template name appearing inside user-facing text or as a word in code strings
        if (new RegExp(`(?<![\\w-])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`, "i").test(lower) &&
          !/^\s*(import|export \{)/.test(line))
          push("template-name");
      }
    });
  }
  return out;
}

export type Opts = {
  template: string;
  client: string;
  out: string;
  root: string;
  pub: string;
  pkgPath: string;
  build: boolean;
  force: boolean;
};
export type Result = { ok: boolean; lines: string[]; findings: Finding[]; dir: string };

const FORBIDDEN_OUT = ["templates", "public", "app", "registry"];

function replaceAll(body: string, from: string, to: string) {
  return from ? body.split(from).join(to) : body;
}

export async function generate(o: Opts): Promise<Result> {
  const lines: string[] = [];
  const out = resolve(o.out);
  const cwd = process.cwd();
  for (const f of FORBIDDEN_OUT)
    if (!relative(resolve(cwd, f), out).startsWith(".."))
      throw new Error(`Refusing to write into ${f}/; choose an output such as exports/demos/x`);
  const rootAbs = resolve(o.root);
  if (!relative(rootAbs, out).startsWith("..")) throw new Error("Output must be outside the templates root");
  if (existsSync(out) && readdirSync(out).length && !o.force) throw new Error(`Output exists and is not empty: ${out}`);

  const parsed = clientSchema.safeParse(JSON.parse(text(o.client)));
  if (!parsed.success)
    throw new Error(
      "client.json invalid: " + parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"} ${i.message}`).join("; "),
    );
  const client = parsed.data;
  const { dir: srcDir, manifest } = findTemplate(o.root, o.template);

  // Copy template -> out/templates/<industry>/<slug>/
  const rel = norm(relative(rootAbs, srcDir));
  const destDir = join(out, "templates", rel);
  const files: Record<string, string> = {};
  for (const p of walk(srcDir)) {
    const r = norm(relative(srcDir, p));
    const dest = join(destDir, r);
    mkdirSync(dirname(dest), { recursive: true });
    if (SCAN.test(r)) {
      files[r] = text(p);
    } else copyFileSync(p, dest);
  }

  // Tokens: apply colour/font overrides; also swap the old hex literal in css/tsx
  const tokPath = "tokens.json";
  const tokens = files[tokPath] ? JSON.parse(files[tokPath]) : { colors: {}, fonts: {} };
  const unknown: string[] = [];
  for (const [k, v] of Object.entries(client.colors)) {
    const old = tokens.colors?.[k];
    if (!old) {
      unknown.push(`colors.${k}`);
      continue;
    }
    for (const f of Object.keys(files))
      if (/\.(css|tsx?)$/.test(f)) files[f] = replaceAll(files[f], old, v);
    tokens.colors[k] = v;
  }
  for (const [k, choice] of Object.entries(client.fonts)) {
    const old = tokens.fonts?.[k];
    if (!old) {
      unknown.push(`fonts.${k}`);
      continue;
    }
    for (const f of Object.keys(files))
      if (/\.(css|tsx?)$/.test(f)) files[f] = replaceAll(files[f], old, FONT_CHOICES[choice]);
    tokens.fonts[k] = FONT_CHOICES[choice];
  }
  if (unknown.length) lines.push(`warn: client tokens not in template: ${unknown.join(", ")}`);
  files[tokPath] = JSON.stringify(tokens, null, 2) + "\n";

  // Copy: name, explicit swaps, language
  const names = [manifest.name ?? ""].filter(Boolean);
  for (const f of Object.keys(files)) {
    if (!/\.(tsx?|css)$/.test(f) || f === "template.json") continue;
    let b = files[f];
    for (const n of names) b = replaceAll(b, n, client.businessName);
    for (const [from, to] of Object.entries(client.copy)) b = replaceAll(b, from, to);
    files[f] = b;
  }

  // Images: client file replaces the template asset (same path, converted format) and assets.json
  const assetBase = join(out, "public", "templates", manifest.id);
  mkdirSync(assetBase, { recursive: true });
  const srcAssets = join(o.pub, "templates", manifest.id);
  if (existsSync(srcAssets))
    for (const p of walk(srcAssets)) {
      const dest = join(assetBase, norm(relative(srcAssets, p)));
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(p, dest);
    }
  const clientDir = dirname(resolve(o.client));
  let assetsJson: Record<string, unknown>[] = files["assets.json"] ? JSON.parse(files["assets.json"]) : [];
  const swapped = new Set<string>();
  const pending: Promise<unknown>[] = [];
  for (const img of [...client.images, ...(client.logo ? [{ replace: "logo", file: client.logo, alt: client.businessName + " logo" }] : [])]) {
    const src = resolve(clientDir, img.file);
    if (!existsSync(src)) throw new Error(`Image not found: ${img.file}`);
    const match = assetsJson.find((a) => String(a.path) === img.replace || String(a.path).replace(/\.\w+$/, "") === img.replace);
    const oldName = match ? String(match.path) : img.replace;
    const ext = (n: string) => n.slice(n.lastIndexOf(".") + 1).toLowerCase();
    const raster = (n: string) => /^(png|jpe?g|webp|avif)$/.test(ext(n));
    let newName = oldName;
    if (raster(oldName) && raster(src)) {
      // keep the original path so every reference stays valid; convert format
      const fmt = ext(oldName) === "jpg" ? "jpeg" : (ext(oldName) as "png" | "jpeg" | "webp" | "avif");
      pending.push(sharp(src).toFormat(fmt).toFile(join(assetBase, oldName)));
    } else if (ext(oldName) === ext(src)) {
      copyFileSync(src, join(assetBase, oldName));
    } else {
      // format cannot be converted (e.g. svg <-> raster): rewrite exact filename references
      newName = "client-" + basename(src);
      copyFileSync(src, join(assetBase, newName));
      for (const f of Object.keys(files))
        if (/\.(tsx?|css)$/.test(f)) files[f] = replaceAll(files[f], oldName, newName);
      swapped.add(oldName);
    }
    assetsJson = assetsJson.filter((a) => a !== match);
    assetsJson.push({ path: newName, alt: img.alt, origin: "Supplied by client", author: client.businessName, license: "Client-owned", redistribute: false, clientUse: true });
  }
  files["assets.json"] = JSON.stringify(assetsJson, null, 2) + "\n";
  await Promise.all(pending);
  // the template's original image must not ship in the demo
  for (const s of swapped) rmSync(join(assetBase, s), { force: true });

  // Client data record: services, contact, tagline for the owner and later P11 use
  files["client-data.json"] = JSON.stringify(
    { businessName: client.businessName, tagline: client.tagline, services: client.services, contact: client.contact, language: client.language },
    null,
    2,
  );
  files["template.json"] = JSON.stringify(
    { ...JSON.parse(text(join(srcDir, "template.json"))), name: client.businessName, status: "draft", demoOf: manifest.id },
    null,
    2,
  );

  // Leftover claims
  const owned = [
    ...client.services.flatMap((s) => [s.price ?? "", s.name]),
    client.contact.phone ?? "",
    client.contact.email ?? "",
    client.contact.address ?? "",
    ...Object.values(client.copy),
  ];
  const findings = detectClaims(files, { templateNames: names, ownedValues: owned });

  for (const [r, b] of Object.entries(files)) {
    const dest = join(destDir, r);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, b);
  }
  writeStandalone(out, rel, manifest, o.pkgPath, client);
  writeFileSync(
    join(out, "demo-report.json"),
    JSON.stringify({ template: manifest.id, businessName: client.businessName, findings, warnings: lines }, null, 2),
  );

  lines.unshift(`demo ${manifest.id} -> ${out}`);
  if (findings.length) {
    lines.push(`FAIL: ${findings.length} leftover claim(s); first ${Math.min(findings.length, 8)}:`);
    for (const f of findings.slice(0, 8)) lines.push(`  ${f.rule} ${f.file}:${f.line} ${f.text}`);
    return { ok: false, lines, findings, dir: out };
  }
  lines.push("claims: none left");
  if (o.build) {
    const bs = (cmd: string[]) => spawnSync(cmd[0], cmd.slice(1), { cwd: out, encoding: "utf8", shell: true });
    for (const cmd of [["npm", "install", "--no-audit", "--no-fund"], ["npm", "run", "build"]]) {
      const r = bs(cmd);
      if (r.status !== 0) {
        lines.push(`FAIL: ${cmd.join(" ")}`, ...(r.stdout + r.stderr).split("\n").slice(-8));
        return { ok: false, lines, findings, dir: out };
      }
    }
    lines.push("build: pass");
  } else lines.push("build: not run (pass --build)");
  return { ok: true, lines, findings, dir: out };
}

type Manifest = { id: string; pages?: { path: string; file?: string }[]; layoutFile?: string; dependencies?: string[] };

function writeStandalone(out: string, rel: string, manifest: Manifest, pkgPath: string, client: Client) {
  const pkg = JSON.parse(text(pkgPath));
  const deps: Record<string, string> = {};
  for (const n of ["next", "react", "react-dom", ...(manifest.dependencies ?? [])]) {
    if (!pkg.dependencies?.[n]) throw new Error("Undeclared dependency " + n);
    deps[n] = pkg.dependencies[n];
  }
  const tailwind = existsSync(join(out, "templates", rel, "styles", "tailwind.css"));
  const dev: Record<string, string> = {
    ...Object.fromEntries(Object.entries(pkg.devDependencies ?? {}).filter(([k]) => k === "typescript" || k.startsWith("@types/"))) as Record<string, string>,
    ...(tailwind
      ? { tailwindcss: pkg.devDependencies.tailwindcss, "@tailwindcss/postcss": pkg.devDependencies["@tailwindcss/postcss"], postcss: pkg.devDependencies.postcss }
      : {}),
  };
  const put = (f: string, b: string) => {
    const p = join(out, f);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, b);
  };
  put(
    "package.json",
    JSON.stringify(
      { name: manifest.id.toLowerCase() + "-demo", private: true, scripts: { dev: "next dev", build: "next build --webpack", start: "next start" }, dependencies: deps, devDependencies: dev },
      null,
      2,
    ),
  );
  if (tailwind) put("postcss.config.mjs", 'export default { plugins: { "@tailwindcss/postcss": {} } };\n');
  put(
    "lib/model.ts",
    'export const url=(_id:string,path="/")=>path;\nexport const asset=(id:string,path:string)=>"/templates/"+id+"/"+path;\n',
  );
  const tokens = JSON.parse(text(join(out, "templates", rel, "tokens.json")));
  const vars: Record<string, string> = {};
  for (const [g, group] of Object.entries<Record<string, string>>(tokens))
    for (const [k, v] of Object.entries(group)) vars[`--${g === "colors" ? "color" : g === "fonts" ? "font" : g}-${k}`] = v;
  const layout = (manifest.layoutFile ?? "layouts/Main.tsx").replace(/\.tsx$/, "");
  put(
    "app/layout.tsx",
    `import Layout from "../templates/${rel}/${layout}";\nimport type {ReactNode,CSSProperties} from "react";\n` +
      `export const metadata = { title: ${JSON.stringify(client.businessName)}, description: ${JSON.stringify(client.tagline)} };\n` +
      `export default function Root({children}:{children:ReactNode}){return <html lang=${JSON.stringify(client.language)}><body style={{margin:0}}><div style={${JSON.stringify({ ...vars, display: "block" })} as CSSProperties}><Layout>{children}</Layout></div></body></html>}\n`,
  );
  for (const p of manifest.pages ?? []) {
    const route = norm(join("app", p.path, "page.tsx"));
    put(route, `export {default} from "${norm(relative(dirname(join(out, route)), join(out, "templates", rel, (p.file ?? "").replace(/\.tsx$/, ""))))}";\n`);
  }
  put("tsconfig.json", JSON.stringify({ compilerOptions: { target: "ES2022", lib: ["dom", "dom.iterable", "esnext"], strict: true, noEmit: true, esModuleInterop: true, module: "esnext", moduleResolution: "bundler", resolveJsonModule: true, isolatedModules: true, jsx: "react-jsx", skipLibCheck: true }, include: ["**/*.ts", "**/*.tsx"], exclude: ["node_modules"] }, null, 2));
}

export async function run(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      template: { type: "string" },
      client: { type: "string" },
      out: { type: "string" },
      root: { type: "string", default: "templates" },
      public: { type: "string", default: "public" },
      build: { type: "boolean", default: false },
      force: { type: "boolean", default: false },
    },
  });
  if (!values.template || !values.client || !values.out) {
    console.error("usage: npm run demo -- --template <ID> --client client.json --out exports/demos/<name> [--build]");
    return 2;
  }
  try {
    const r = await generate({
      template: values.template,
      client: values.client,
      out: values.out,
      root: values.root!,
      pub: values.public!,
      pkgPath: "package.json",
      build: values.build!,
      force: values.force!,
    });
    console.log(r.lines.join("\n"));
    return r.ok ? 0 : 1;
  } catch (e) {
    console.error((e as Error).message);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await run(process.argv.slice(2)));
