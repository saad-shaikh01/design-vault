import { previewCredentials } from "./preview-auth";
import { chromium } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import sharp from "sharp";
import { url, type Entry } from "../lib/model";
import { setTimeout as wait } from "node:timers/promises";
export async function capture(
  item: Entry,
  revision: string,
  port: number,
  force: boolean,
) {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("Invalid port");
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  try {
    const dir = "public/previews/" + item.id + "/",
      report = dir + "captures.json";
    mkdirSync(dir, { recursive: true });
    const version = browser.version();
    const previous = existsSync(report)
      ? JSON.parse(readFileSync(report, "utf8"))
      : null;
    const files: Record<string, string> =
      !force && previous?.revision === revision && previous.version === version
        ? previous.files
        : {};
    const hash = (data: Buffer) =>
      createHash("sha256").update(data).digest("hex");
    const save = () => {
      writeFileSync(
        report + ".tmp",
        JSON.stringify({ revision, version, files }, null, 2),
      );
      renameSync(report + ".tmp", report);
    };
    for (const route of item.pages)
      for (const [width, height] of [
        [1440, 900],
        [768, 1024],
        [390, 844],
      ]) {
        const key =
          (route.path === "/"
            ? "home"
            : "page_" + route.path.slice(1).replaceAll("/", "~")) +
          (width === 1440 ? "" : "_" + width);
        const targets = [key, ...route.sections.map((k) => key + "__" + k)].map(
          (k) => k + ".webp",
        );
        if (
          targets.every(
            (t) =>
              files[t] &&
              existsSync(dir + t) &&
              hash(readFileSync(dir + t)) === files[t],
          )
        )
          continue;
        for (let attempt = 0; attempt < 3; attempt++) {
          const context = await browser.newContext({
            viewport: { width, height },
            httpCredentials: previewCredentials(port),
            reducedMotion: "reduce",
          });
          const page = await context.newPage();
          try {
            const errors: string[] = [];
            page.on("pageerror", (err) => errors.push(err.message));
            const response = await page.goto(
              "http://127.0.0.1:" + port + url(item.id, route.path),
            );
            if (!response?.ok())
              throw Error("Preview unavailable " + response?.status());
            await page.evaluate(async () => {
              document
                .querySelectorAll("img")
                .forEach((img) => (img.loading = "eager"));
              await Promise.all([...document.images].map((i) => i.decode()));
              await document.fonts.ready;
              if (document.documentElement.scrollWidth > innerWidth)
                throw Error("Horizontal overflow");
            });
            const audit = await new AxeBuilder({ page }).analyze();
            const violations = audit.violations.filter((v) =>
              ["critical", "serious"].includes(v.impact ?? ""),
            );
            if (violations.length || errors.length)
              throw Error(
                JSON.stringify({
                  errors,
                  violations: violations.map((x) => x.id),
                }),
              );
            for (const [i, name] of targets.entries()) {
              const options = {
                animations: "disabled" as const,
                timeout: 6000,
              };
              const png =
                i === 0
                  ? await page.screenshot({ ...options, fullPage: true })
                  : await page
                      .locator('[data-section="' + route.sections[i - 1] + '"]')
                      .screenshot(options);
              const bytes = await sharp(png).webp({ quality: 88 }).toBuffer();
              writeFileSync(dir + name, bytes);
              files[name] = hash(bytes);
            }
            save();
            console.log(JSON.stringify({ key, attempt, targets }));
            break;
          } catch (e) {
            if (
              attempt === 2 ||
              !String(e).match(/ERR_CONNECTION|Timeout|unavailable 5/)
            )
              throw e;
            await wait(500 * 2 ** attempt);
          } finally {
            await context.close();
          }
        }
      }
    console.log(
      JSON.stringify({ id: item.id, count: Object.keys(files).length }),
    );
  } finally {
    await browser.close();
  }
}
