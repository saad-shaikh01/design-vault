import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import tailwind from "@tailwindcss/postcss";
import postcss from "postcss";
import { unzipSync } from "fflate";
import { expect, test } from "vitest";

test("scaffold compiles local utilities and carries its compiler through both exports", async () => {
  mkdirSync("exports", { recursive: true });
  const cwd = mkdtempSync(resolve("exports/styling-"));
  const read = (file: string) => readFileSync(join(cwd, file), "utf8");
  const run = (script: string, ...args: string[]) =>
    execFileSync(
      process.execPath,
      ["--import", "tsx", "scripts/" + script + ".ts", ...args],
      { cwd },
    );
  try {
    for (const file of ["lib", "scripts", "package.json", "postcss.config.mjs"])
      cpSync(file, join(cwd, file), { recursive: true });
    mkdirSync(join(cwd, "templates"));
    run(
      "vault",
      "create",
      "--industry",
      "agency",
      "--slug",
      "sample",
      "--prefix",
      "TST",
    );
    run("vault", "index");
    const folder = "templates/agency/sample/";
    const entry = folder + "styles/tailwind.css";
    writeFileSync(
      join(cwd, "outside.ts"),
      'export const other = "dv:underline"',
    );
    const { css } = await postcss([tailwind({ base: cwd })]).process(
      read(entry),
      { from: join(cwd, entry) },
    );
    expect(css).toContain(String.raw`.dv\:md\:text-6xl`);
    expect(css).toContain("var(--spacing-edge)");
    expect(css).not.toContain(String.raw`.dv\:underline`);
    expect(css).not.toContain("::file-selector-button");
    run("tools", "export", "--id", "TST-001");
    run("tools", "pack", "--id", "TST-001");
    const out = "exports/TST-001/";
    const zip = unzipSync(
      readFileSync(join(cwd, "exports/TST-001-context.zip")),
    );
    for (const file of [
      entry,
      "postcss.config.mjs",
      folder + "layouts/Main.tsx",
    ]) {
      expect(read(out + file)).toBe(read(file));
      expect(Buffer.from(zip[file]).toString()).toBe(read(file));
    }
    const deps = JSON.parse(read(out + "package.json")).devDependencies;
    expect(deps.tailwindcss).toMatch(/^4\./);
    expect(deps).toMatchObject(
      JSON.parse(Buffer.from(zip["styling.json"]).toString()).devDependencies,
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}, 30000);
