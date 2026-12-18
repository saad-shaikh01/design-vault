import { zipSync, strToU8 } from "fflate";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { site, pages } from "./site";
import { readAsset } from "./store";
import type { Lead } from "./model";
const file = (k: string) => (k === "home" ? "index" : k) + ".html";
export function portable(l: Lead) {
  if (!l.demo) throw Error("Create a demo first");
  const data: Record<string, Uint8Array> = {};
  if (l.demo.art) data["brand.webp"] = readAsset(l.demo.art, l.id);
  for (const page of pages)
    data[file(page)] = strToU8(
      site(l.profile, l.demo, page, file, l.demo.art ? "brand.webp" : "", true),
    );
  return zipSync(data);
}
export async function walkthrough(l: Lead) {
  if (!l.demo) throw Error("Create a demo first");
  const dir = await mkdtemp(
    join(process.env.STUDIO_DIR || ".studio", "render-"),
  );
  try {
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH,
    });
    try {
      const tab = await browser.newPage({
        viewport: { width: 1280, height: 800 },
        javaScriptEnabled: false,
      });
      const art = l.demo.art
        ? "data:image/webp;base64," +
          readAsset(l.demo.art, l.id).toString("base64")
        : "";
      const shots = ["home", "services", "about", "contact"];
      for (const [i, key] of shots.entries()) {
        await tab.setContent(site(l.profile, l.demo, key, () => "#", art));
        await tab.screenshot({ path: join(dir, i + ".png") });
      }
    } finally {
      await browser.close();
    }
    const path = join(dir, "tour.mp4");
    await writeFile(
      join(dir, "shots.txt"),
      ["0", "1", "2", "3"]
        .map((i) => "file '" + i + ".png'\nduration 7.5")
        .join("\n") + "\nfile '3.png'\n",
    );
    await promisify(execFile)(
      process.env.FFMPEG_PATH || "ffmpeg",
      [
        "-loglevel",
        "error",
        "-f",
        "concat",
        "-safe",
        "1",
        "-i",
        join(dir, "shots.txt"),
        "-vf",
        "fps=24,format=yuv420p",
        "-c:v",
        "libx264",
        "-threads",
        "2",
        "-movflags",
        "+faststart",
        path,
      ],
      { timeout: 60000 },
    );
    return new Uint8Array(await readFile(path));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
