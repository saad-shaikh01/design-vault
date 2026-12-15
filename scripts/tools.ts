import { parseArgs } from "node:util";
import { catalog } from "../registry/catalog";
import { createHash } from "node:crypto";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  lstatSync,
  renameSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { zipSync } from "fflate";
import { variables } from "../lib/model";
import { capture } from "./capture";
import pkg from "../package.json";

const command = process.argv[2];
const { id, out, port, force } = parseArgs({
  args: process.argv.slice(3),
  options: {
    id: { type: "string" },
    out: { type: "string" },
    port: { type: "string", default: "3000" },
    force: { type: "boolean" },
  },
}).values;
const item = catalog.find((x) => x.id === id);
if (!item) throw Error("Supply a known --id");
const hash = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");
const files: Record<string, Uint8Array> = {};
function add(path: string) {
  if (
    path
      .split("/")
      .some((_, i, a) =>
        lstatSync(a.slice(0, i + 1).join("/")).isSymbolicLink(),
      )
  )
    throw Error("Symlink " + path);
  const data = readFileSync(path);
  if (
    /-----BEGIN .*PRIVATE KEY|(?:api[_-]?key|password|secret|access_token)\s*[:=]\s*["'][^"']+/i.test(
      data.toString(),
    )
  )
    throw Error("Possible secret: " + path);
  files[path] = data;
}
for (const name of readdirSync(item.folder, {
  recursive: true,
  encoding: "utf8",
}).sort()) {
  const path = item.folder + "/" + name.replaceAll("\\", "/");
  if (lstatSync(path).isSymbolicLink()) throw Error(path);
  if (
    /^[\w/-]+(?:\.module)?\.(tsx?|css|json|md)$/.test(path) &&
    lstatSync(path).isFile()
  )
    add(path);
}
const assets: {
  path: string;
  redistribute: boolean;
  clientUse: boolean;
  license: string;
}[] = JSON.parse(readFileSync(item.folder + "/assets.json", "utf8"));
for (const a of assets) add("public/templates/" + item.id + "/" + a.path);
const usesTailwind = Object.hasOwn(files, item.folder + "/styles/tailwind.css");
const styling = usesTailwind
  ? {
      tailwindcss: pkg.devDependencies.tailwindcss,
      "@tailwindcss/postcss": pkg.devDependencies["@tailwindcss/postcss"],
      postcss: pkg.devDependencies.postcss,
    }
  : {};
if (usesTailwind) {
  add("postcss.config.mjs");
  files["styling.json"] = Buffer.from(
    JSON.stringify({ devDependencies: styling }, null, 2),
  );
}
const inventory = () =>
  Object.fromEntries(Object.entries(files).map(([k, v]) => [k, hash(v)]));
const revision = hash(JSON.stringify(inventory()));
if (command === "capture") {
  await capture(item, revision, Number(port), !!force);
} else {
  if (
    item.sourceLicense !== "owned" ||
    assets.some((a) => !a.redistribute || !a.clientUse || !a.license.trim())
  )
    throw Error(
      "Export blocked: verify source ownership and replace restricted assets",
    );
  const dir = resolve(
    out ?? "exports/" + item.id + (command === "pack" ? "-context.zip" : ""),
  );
  if (existsSync(dir)) throw Error("Output exists: " + dir);
  if (
    ["templates", "public", "app", "registry"].some(
      (x) => !relative(x, dir).startsWith(".."),
    )
  )
    throw Error("Choose an output outside library source");
  function put(name: string, value: string) {
    files[name] = Buffer.from(value);
  }
  if (command === "pack") {
    const base = "public/previews/" + item.id;
    const record = base + "/captures.json";
    if (existsSync(record)) {
      const report = JSON.parse(readFileSync(record, "utf8"));
      if (report.revision !== revision)
        throw Error("Recapture stale screenshots");
      add(record);
      for (const path of readdirSync(base))
        if (
          path.endsWith(".webp") &&
          report.files[path] === hash(readFileSync(base + "/" + path))
        )
          add(base + "/" + path);
    }
    add("lib/model.ts");
    put(
      "START-HERE.md",
      "# " +
        item.name +
        (usesTailwind
          ? "\n\nInstall the devDependencies in styling.json. Keep postcss.config.mjs and the layout CSS import. Utilities use the dv: prefix without Preflight."
          : "") +
        "\n\nRead " +
        item.folder +
        "/DESIGN.md, tokens.json and template.json. Compare the page and section captures under " +
        base +
        " when available. Adapt the primary design to the new brief in a separate project. Verify at 390, 768 and 1440 pixels. Preserve credits in assets.json.\n",
    );
    put("inventory.json", JSON.stringify(inventory(), null, 2));
    mkdirSync(dirname(dir), { recursive: true });
    writeFileSync(dir, zipSync(files), { flag: "wx" });
  } else if (command === "export") {
    const deps: Record<string, string> = {};
    for (const name of ["next", "react", "react-dom", ...item.dependencies]) {
      if (!Object.hasOwn(pkg.dependencies, name))
        throw Error("Undeclared dependency " + name);
      deps[name] = pkg.dependencies[name as keyof typeof pkg.dependencies];
    }
    put(
      "package.json",
      JSON.stringify(
        {
          name: item.id.toLowerCase(),
          private: true,
          scripts: {
            dev: "next dev",
            build: "next build --webpack",
            start: "next start",
          },
          dependencies: deps,
          devDependencies: {
            ...styling,
            ...Object.fromEntries(
              Object.entries(pkg.devDependencies).filter(
                ([k]) => k === "typescript" || k.startsWith("@types/"),
              ),
            ),
          },
        },
        null,
        2,
      ),
    );
    put(
      "lib/model.ts",
      'export const url=(_id:string,path="/")=>path; export const asset=(id:string,path:string)=>"/templates/"+id+"/"+path;',
    );
    const source = (f: string) => item.folder + "/" + f.slice(0, -4);
    put(
      "app/layout.tsx",
      'import Layout from "../' +
        source(item.layoutFile) +
        '";import type {ReactNode,CSSProperties} from "react";export default function Root({children}:{children:ReactNode}){return <html lang="en"><body style={{margin:0}}><div style={' +
        JSON.stringify({ ...variables(item.tokens), display: "block" }) +
        " as CSSProperties}><Layout>{children}</Layout></div></body></html>}",
    );
    for (const p of item.pages) {
      const route = join("app", p.path, "page.tsx").replaceAll("\\", "/");
      put(
        route,
        'export {default} from "' +
          relative(dirname(route), source(p.file)).replaceAll("\\", "/") +
          '";',
      );
    }
    const temp = dir + ".stage-" + process.pid;
    mkdirSync(dirname(dir), { recursive: true });
    mkdirSync(temp);
    for (const [k, data] of Object.entries(files)) {
      const file = join(temp, k);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, data, { flag: "wx" });
    }
    renameSync(temp, dir);
  } else throw Error("Unknown command");
  console.log(JSON.stringify({ command, id, dir, revision }));
}
