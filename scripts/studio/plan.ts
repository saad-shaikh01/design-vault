import { z } from "zod";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, mkdirSync, copyFileSync } from "node:fs";
import { atomic } from "./assets";
import { manifest } from "../../lib/model";
import demos from "../../research/studio/demos.json";
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const text = z.string().trim().min(2).max(360);
const strings = z.array(text).max(24);
const memory = z.strictObject({ prefer: strings, avoid: strings });
const path = "research/preferences.json";
export function json(file: string): unknown {
  return JSON.parse(readFileSync(file, "utf8"));
}
export function save(file: string, value: unknown) {
  atomic(file, JSON.stringify(value, null, 2) + "\n");
}
export function feedback(kind: string, value: string) {
  const k = z.enum(["prefer", "avoid"]).parse(kind),
    other = k === "prefer" ? "avoid" : "prefer";
  const prefs = memory.parse(json(path));
  const change = text.parse(value);
  prefs[other] = prefs[other].filter((x) => x !== change);
  prefs[k] = Array.from(new Set([...prefs[k], change]));
  save(path, memory.parse(prefs));
  return { updated: k };
}
export const brief = z
  .strictObject({
    brand: text,
    industry: slug,
    slug,
    product: text,
    audience: text,
    action: text,
    direction: text,
    motion: text,
    routes: z
      .array(z.string().regex(/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/))
      .min(1),
    story: z.array(z.tuple([slug, text, text])).min(1),
    exception: text.optional(),
  })
  .superRefine((b, ctx) => {
    const unique = (a: string[]) =>
      a.length === new Set(a.map((s) => s.toLowerCase())).size;
    if (
      !b.routes.includes("/") ||
      !unique(b.routes) ||
      [0, 1, 2].some((i) => !unique(b.story.map((s) => s[i])))
    )
      ctx.addIssue({
        code: "custom",
        message: "Use distinct routes, section IDs, questions and treatments",
      });
    if (
      !b.exception &&
      (b.story.length < 8 ||
        b.story.length > 12 ||
        b.routes.length < 5 ||
        b.routes.length > 10)
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Supply a business reason for a different page or section count",
      });
  });
export type Brief = z.infer<typeof brief>;
export function examples(query: string) {
  const terms = new Set(query.toLowerCase().match(/[a-z0-9]+/g));
  return demos
    .map((d) => ({
      d,
      score: [...terms].filter((t) =>
        (d.title + " " + d.technique).toLowerCase().includes(t),
      ).length,
    }))
    .filter((x) => x.score)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((x) => x.d);
}
export function plan(b: Brief, start = false) {
  const folder = "templates/" + b.industry + "/" + b.slug;
  const profile = JSON.parse(
    execFileSync(process.execPath, ["scripts/motion.ts", b.product], {
      encoding: "utf8",
    }),
  );
  const prefs = memory.parse(json(path));
  const result = {
    brief: b,
    profile,
    examples: examples(b.motion),
    prefs,
    shotList: b.story.map(([key, question, visual]) => ({
      key,
      prompt: [
        b.product,
        b.direction,
        visual,
        "No text or interface in artwork. Preserve the master geometry, lighting and color.",
      ].join(". "),
      question,
    })),
  };
  mkdirSync(".studio", { recursive: true });
  const file = ".studio/" + b.industry + "-" + b.slug + ".json";
  save(file, result);
  if (start) {
    if (!existsSync(folder))
      execFileSync(
        process.execPath,
        [
          "--import",
          "tsx",
          "scripts/vault.ts",
          "create",
          "--industry",
          b.industry,
          "--slug",
          b.slug,
        ],
        { stdio: "inherit" },
      );
    const m = manifest.parse(json(folder + "/template.json"));
    if (m.status !== "draft")
      throw Error("Only draft templates may be initialized");
    mkdirSync(folder + "/animations", { recursive: true });
    for (const mod of ["timeline", "sequence", "effects", "scene"]) {
      const target = folder + "/animations/" + mod + ".ts";
      if (!existsSync(target))
        copyFileSync("scripts/studio/kit/" + mod + ".ts", target);
    }
    execFileSync(
      process.execPath,
      ["--import", "tsx", "scripts/vault.ts", "index"],
      { stdio: "inherit" },
    );
  }
  return {
    file,
    folder,
    profile,
    examples: result.examples.map((d) => d.name),
    prefs,
  };
}
