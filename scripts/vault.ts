import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  lstatSync,
  renameSync,
} from "node:fs";
import { parseArgs } from "node:util";
import { createHash } from "node:crypto";
import { manifest, tokens, type Entry } from "../lib/model";
import { z } from "zod";
const read = (p: string) => readFileSync(p, "utf8");
function safe(p: string) {
  let part = "";
  for (const s of p.split("/")) {
    part = part ? part + "/" + s : s;
    if (lstatSync(part).isSymbolicLink()) throw Error("Symlink: " + part);
  }
  return p;
}
function folders(base: string) {
  return readdirSync(safe(base), { withFileTypes: true })
    .filter((d) => {
      if (d.isSymbolicLink()) throw Error(d.name);
      return d.isDirectory();
    })
    .map((d) => base + "/" + d.name)
    .sort();
}
function load<T>(p: string, s: z.ZodType<T>) {
  try {
    return s.parse(JSON.parse(read(safe(p))));
  } catch (e) {
    throw Error(p + " " + String(e));
  }
}
const assets = z.array(
  z.strictObject({
    path: z.string().regex(/^(?:[\w-]+\/)*[\w-]+\.[\w]+$/),
    origin: z.string(),
    author: z.string(),
    license: z.string(),
    redistribute: z.boolean(),
    clientUse: z.boolean(),
  }),
);
const ids = new Set<string>(),
  entries: Entry[] = [];
for (const folder of folders("templates").flatMap(folders)) {
  const m = load(folder + "/template.json", manifest);
  if (ids.has(m.id) || folder.split("/")[1] !== m.industry)
    throw Error(folder + " duplicate ID or wrong industry");
  ids.add(m.id);
  if (m.status === "retired") continue;
  for (const f of [
    m.layoutFile,
    ...(m.components ?? []).map((c) => c.file),
    ...m.pages.map((p) => p.file),
    ...m.sections.map((s) => s.file),
  ])
    safe(folder + "/" + f);
  if (!read(safe(folder + "/DESIGN.md")).trim())
    throw Error(folder + " missing design notes");
  for (const a of load(folder + "/assets.json", assets))
    safe("public/templates/" + m.id + "/" + a.path);
  const thumbnail = "/previews/" + m.id + "/home.webp";
  entries.push({
    ...m,
    folder,
    tokens: load(folder + "/tokens.json", tokens),
    thumbnail: existsSync("public" + thumbnail) ? thumbnail : null,
  });
}
const command = process.argv[2];
if (command === "create") {
  const { industry, slug, prefix } = parseArgs({
    args: process.argv.slice(3),
    options: {
      industry: { type: "string" },
      slug: { type: "string" },
      prefix: { type: "string" },
    },
  }).values;
  const valid = /^[a-z0-9]+(-[a-z0-9]+)*$/;
  if (!industry || !slug || !valid.test(industry) || !valid.test(slug))
    throw Error("Supply --industry and --slug in kebab-case");
  const code = prefix ?? industry.replaceAll("-", "").slice(0, 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) throw Error("Use --prefix ABC");
  let i = 1;
  while (ids.has(code + "-" + String(i).padStart(3, "0"))) i++;
  const id = code + "-" + String(i).padStart(3, "0");
  const dir = "templates/" + industry + "/" + slug;
  if (existsSync(dir) || existsSync("public/templates/" + id))
    throw Error("Destination already exists");
  mkdirSync(dir, { recursive: true });
  for (const part of [
    "pages",
    "layouts",
    "styles",
    "sections",
    "components",
    "data",
    "animations",
  ])
    mkdirSync(dir + "/" + part);
  mkdirSync("public/templates/" + id, { recursive: true });
  const write = (name: string, value: string) =>
    writeFileSync(dir + "/" + name, value, { flag: "wx" });
  write(
    "template.json",
    JSON.stringify(
      manifest.parse({
        schemaVersion: 1,
        id,
        name: slug,
        industry,
        niche: industry,
        version: "0.1.0",
        status: "draft",
        styles: ["minimal"],
        theme: "light",
        layout: "single-column",
        layoutFile: "layouts/Main.tsx",
        pages: [{ path: "/", file: "pages/Home.tsx", sections: [] }],
        sections: [],
        dependencies: [],
        sourceLicense: "owned",
      }),
      null,
      2,
    ),
  );
  write(
    "styles/tailwind.css",
    `@layer theme, utilities;
@import "tailwindcss/theme.css" layer(theme) prefix(dv);
@import "tailwindcss/utilities.css" layer(utilities) source(none) prefix(dv);
@source "../**/*.{ts,tsx}";
`,
  );
  write(
    "layouts/Main.tsx",
    'import "../styles/tailwind.css"; import type {ReactNode} from "react"; export default function Main({children}:{children:ReactNode}){return <main className="dv:box-border dv:min-h-dvh dv:px-(--spacing-edge)">{children}</main>}',
  );
  write(
    "pages/Home.tsx",
    `export default function Home(){return <h1 className="dv:m-0 dv:text-4xl dv:md:text-6xl">${slug}</h1>}`,
  );
  write(
    "DESIGN.md",
    "# " +
      slug +
      "\n\n## Audience, decision and primary action\n\n## Competitor URLs, observations and gaps\n\n## Page and section rationale\n\n## Differences from the nearest vault designs\n\n## Motion, keyboard and reduced motion\n\n## Assets and permissions\n",
  );
  write(
    "tokens.json",
    '{"colors":{},"fonts":{},"spacing":{"edge":"clamp(1rem, 4vw, 6rem)"}}',
  );
  write("assets.json", "[]");
  console.log(JSON.stringify({ id, dir }));
} else if (command === "index" || command === "validate") {
  const imports = entries.flatMap((m) =>
    [m.layoutFile, ...m.pages.map((p) => p.file)].map(
      (f) =>
        JSON.stringify(m.folder + "/" + f) +
        ':()=>import("../' +
        m.folder +
        "/" +
        f.slice(0, -4) +
        '")',
    ),
  );
  const output =
    'import type {Entry} from "../lib/model"\nexport const catalog:Entry[]=' +
    JSON.stringify(entries, null, 2) +
    "\n";
  const files: Record<string, string> = {
    "catalog.ts": output,
    "imports.ts":
      "export const modules={" + [...new Set(imports)].join(",") + "}\n",
  };
  if (command === "index") {
    mkdirSync("registry", { recursive: true });
    for (const [file, body] of Object.entries(files)) {
      const dest = "registry/" + file;
      if (existsSync(dest) && read(dest) === body) continue;
      writeFileSync(dest + ".tmp", body);
      renameSync(dest + ".tmp", dest);
    }
  }
  console.log(
    JSON.stringify({
      command,
      count: entries.length,
      hash: createHash("sha256").update(output).digest("hex"),
    }),
  );
} else throw Error("Invalid command");
