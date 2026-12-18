import { previewCredentials } from "../preview-auth";
import { chromium } from "@playwright/test";
import { existsSync, readFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { manifest } from "../../lib/model";
import { json, save, type Brief } from "./plan";
import { digest } from "./assets";
const rating = z.number().int().min(0).max(100);
export const review = z.strictObject({
  hash: z.string().length(64),
  assets: rating,
  direction: rating,
  motion: rating,
  typography: rating,
  responsive: rating,
  performance: rating,
  blockers: z.array(z.string()),
  notes: z.string().min(40),
});
export function score(r: z.infer<typeof review>) {
  const value =
    (25 * r.assets +
      20 * r.direction +
      20 * r.motion +
      15 * r.typography +
      10 * r.responsive +
      10 * r.performance) /
    100;
  return {
    value,
    passed:
      r.blockers.length === 0 &&
      value >= 90 &&
      Math.min(
        r.assets,
        r.direction,
        r.motion,
        r.typography,
        r.responsive,
        r.performance,
      ) >= 80,
  };
}
function current(b: Brief) {
  const dir = "templates/" + b.industry + "/" + b.slug;
  const m = manifest.parse(json(dir + "/template.json"));
  const hash = digest(
    JSON.stringify([
      b,
      ...[dir, "public/templates/" + m.id].flatMap((root) =>
        readdirSync(root, { recursive: true, withFileTypes: true })
          .filter((d) => d.isFile())
          .map((d) => {
            const f = join(d.parentPath, d.name);
            return [f.replaceAll("\\", "/"), digest(readFileSync(f))];
          })
          .sort(),
      ),
    ]),
  );
  return { hash, m, dir: ".studio/" + m.id };
}
const report = z.object({
  hash: z.string(),
  issues: z.array(z.string()),
  widths: z.array(z.number()).min(6),
});
export function gate(b: Brief, notes: string) {
  const { hash, dir, m } = current(b);
  const run = report.parse(json(dir + "/audit.json"));
  const visual = review.parse(json(notes));
  if (hash !== run.hash || hash !== visual.hash)
    throw Error("Stale review. Rebuild and audit current source.");
  const result = score(visual);
  const fixes = [...run.issues, ...visual.blockers];
  const evidence = "public/previews/" + m.id + "/";
  const captured = z
    .object({ files: z.record(z.string(), z.string()) })
    .parse(json(evidence + "captures.json"));
  for (const route of m.pages) {
    const page =
      route.path === "/"
        ? "home"
        : "page_" + route.path.slice(1).replaceAll("/", "~");
    for (const suffix of ["", "_768", "_390"]) {
      for (const section of ["", ...route.sections.map((k) => "__" + k)]) {
        const name = page + suffix + section + ".webp";
        if (
          !existsSync(evidence + name) ||
          captured.files[name] !== digest(readFileSync(evidence + name))
        )
          fixes.push("Recapture " + name);
      }
    }
  }
  const ledger =
    dir + "/reviews-" + digest(JSON.stringify(b)).slice(0, 16) + ".json";
  const history = z
    .array(
      z.object({
        hash: z.string(),
        value: z.number(),
        passed: z.boolean(),
        fixes: z.array(z.string()),
        notes: z.string(),
      }),
    )
    .parse(existsSync(ledger) ? json(ledger) : []);
  const other = history.filter((row) => row.hash !== hash);
  const attempt = {
    hash,
    ...result,
    passed: result.passed && !fixes.length,
    fixes,
    notes: visual.notes,
  };
  const entries = [...other, attempt];
  save(ledger, entries);
  const best = entries
    .filter((row) => row.passed)
    .sort((a, b) => b.value - a.value)[0]?.hash;
  if (!attempt.passed)
    throw Error(
      JSON.stringify({
        score: result.value,
        repair: fixes,
        best,
        next: entries.length >= 4 ? "keep draft" : "refine",
        notes: visual.notes,
      }),
    );
  return { ...result, best };
}
export async function audit(b: Brief, port: number, password?: string) {
  const { hash, m, dir } = current(b);
  const widths = [320, 390, 768, 1440, 1920, 2560];
  const issues = new Set<string>(),
    timings: Record<number, number> = {};
  mkdirSync(dir, { recursive: true });
  save(dir + "/audit.json", { hash, widths: [], issues: ["Audit incomplete"] });
  if (
    m.name !== b.brand ||
    m.pages.length !== b.routes.length ||
    b.routes.some((p) => !m.pages.some((x) => x.path === p))
  )
    issues.add("Route or brand mismatch");
  const expected = b.story.map((x) => x[0]).join(",");
  if (m.pages.find((p) => p.path === "/")?.sections.join(",") !== expected)
    issues.add("Story differs from manifest");
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  try {
    for (const width of widths) {
      const record = width === 390 || width === 1440;
      const height =
        width === 320 ? 640 : width <= 390 ? 844 : width > 1600 ? 1080 : 900;
      const page = await browser.newPage({
        viewport: { width, height },
        httpCredentials: previewCredentials(port, password),
        recordVideo: record
          ? {
              dir,
              size: {
                width: Math.min(width, 960),
                height: Math.round(height * Math.min(1, 960 / width)),
              },
            }
          : undefined,
      });
      page.on("pageerror", (e) => issues.add(e.message));
      page.on("response", (r) => {
        if (r.status() >= 400) issues.add(r.url() + " " + r.status());
      });
      const video = page.video();
      await page.goto("http://127.0.0.1:" + port + "/preview/" + m.id);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          [...document.images].map((i) => {
            i.loading = "eager";
            return i.decode();
          }),
        );
      });
      await page.waitForTimeout(350);
      const checks = await page.evaluate(() => {
        const nodes = [
          ...document.querySelectorAll<HTMLElement>("[data-section]"),
        ];
        return {
          keys: nodes.map((el) => el.dataset.section).join(","),
          empty: nodes
            .filter(
              (el) =>
                el.offsetHeight < 32 ||
                el.id !== "section-" + el.dataset.section,
            )
            .map((el) => el.dataset.section),
          overflow: document.documentElement.scrollWidth > innerWidth,
          count: document.querySelectorAll("[data-motion]").length,
        };
      });
      if (
        checks.keys !== expected ||
        checks.empty.length ||
        checks.overflow ||
        !checks.count
      )
        issues.add(width + "px " + JSON.stringify(checks));
      await page.screenshot({ path: dir + "/" + width + ".jpg" });
      if (record) {
        const frames = await page.evaluate(async () => {
          const intervals: number[] = [];
          const bottom = document.documentElement.scrollHeight - innerHeight;
          for (let i = 0; i <= 160; i++) {
            const t = await new Promise<number>((r) =>
              requestAnimationFrame(r),
            );
            scrollTo(0, Math.round(bottom * (1 - Math.abs(i / 80 - 1))));
            intervals.push(t);
          }
          return intervals
            .slice(1)
            .map((x, i) => x - intervals[i])
            .sort((a, b) => a - b);
        });
        timings[width] = Number(
          frames[Math.ceil(frames.length * 0.95) - 1].toFixed(2),
        );
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.waitForTimeout(150);
        if (
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          )
        )
          issues.add("Reduced motion overflow " + width);
      }
      await page.close();
      if (video) {
        await video.saveAs(dir + "/" + width + ".webm");
        await video.delete();
      }
    }
  } finally {
    await browser.close();
  }
  const result = { hash, widths, issues: [...issues], p95ms: timings };
  save(dir + "/audit.json", result);
  if (issues.size) throw Error(JSON.stringify(result));
  return result;
}
