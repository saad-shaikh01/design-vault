import { afterAll, expect, test } from "vitest";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkTemplate, listTemplates, run } from "../scripts/conform";

const root = mkdtempSync(join(tmpdir(), "conform-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const put = (p: string, body: string) => {
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, body);
};
function make(name: string, good: boolean) {
  const d = join(root, "demo", name);
  const manifest = {
    id: good ? "AAA-001" : "BBB-001",
    pages: [{ path: "/", sections: ["hero"] }],
    sections: [
      { key: "hero", file: good ? "sections/Hero.tsx" : "pages/Hero.tsx" },
    ],
  };
  put(join(d, "template.json"), JSON.stringify(manifest));
  if (good) {
    put(
      join(d, "tokens.json"),
      JSON.stringify({
        colors: { ink: "#111111" },
        fonts: { body: "Arial" },
        radius: { card: "8px" },
        spacing: { edge: "5vw" },
      }),
    );
    put(join(d, "sections/Hero.tsx"), "export const H = () => null;");
    put(join(d, "data/copy.ts"), "export const c = {};");
    put(
      join(d, "assets.json"),
      JSON.stringify([{ path: "a.webp", size: 10, alt: "A cup" }]),
    );
    put(join(d, "site.module.css"), ".a { color: var(--color-ink); }");
  } else {
    put(
      join(d, "tokens.json"),
      JSON.stringify({ colors: { ink: "#111111" }, fonts: { body: "Arial" } }),
    );
    put(join(d, "pages/Hero.tsx"), "export const H = () => null;");
    put(join(d, "data.ts"), "export const c = {};");
    put(join(d, "assets.json"), JSON.stringify([{ path: "a.webp" }]));
    put(join(d, "x.module.css"), ".a { color: #abcdef; }");
  }
  return d;
}
const snapshot = (d: string) =>
  readdirSync(d, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map(
      (e) =>
        join(e.parentPath, e.name) +
        readFileSync(join(e.parentPath, e.name), "utf8"),
    )
    .sort()
    .join("|");

test("conforming fixture has no deviations", () => {
  expect(checkTemplate(make("good", true)).findings).toEqual([]);
});
test("deviating fixture reports each deviation", () => {
  const codes = checkTemplate(make("bad", false)).findings.map((x) => x.code);
  expect(codes).toEqual(
    expect.arrayContaining([
      "tokens.group-missing",
      "css.hardcoded-colors",
      "sections.outside-dir",
      "sections.dir-missing",
      "data.dir-missing",
      "assets.size-missing",
      "assets.alt-missing",
    ]),
  );
});
test("missing files are reported, not thrown", () => {
  const d = join(root, "empty");
  mkdirSync(d);
  const codes = checkTemplate(d).findings.map((x) => x.code);
  expect(codes).toContain("manifest.unreadable");
  expect(codes).toContain("tokens.missing");
  expect(codes).toContain("assets.missing");
});
test("cli: --id, --all, usage and read-only", () => {
  const before = snapshot(root);
  expect(listTemplates(root)).toHaveLength(2);
  expect(run(["--id", "AAA-001", "--root", root]).out).toContain(
    "0 deviations",
  );
  expect(run(["--id", "BBB-001", "--root", root]).out).toContain(
    "tokens.group-missing",
  );
  expect(run(["--all", "--root", root]).out).toContain("Total:");
  expect(run([]).code).toBe(2);
  expect(run(["--id", "ZZZ-999", "--root", root]).code).toBe(2);
  expect(snapshot(root)).toBe(before);
});
