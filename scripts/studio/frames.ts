import { execFileSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  renameSync,
  mkdtempSync,
  rmSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { z } from "zod";
import { save, json } from "./plan";
import { digest } from "./assets";
export async function frames(input: string, rate: string = "24") {
  const fps = z.coerce.number().int().min(1).max(60).parse(rate);
  if (!statSync(input).isFile()) throw Error("Choose a local video");
  const h = createHash("sha256");
  for await (const data of createReadStream(input)) h.update(data);
  const key = h.digest("hex") + "-" + fps;
  const base = ".studio/sequences",
    target = join(base, key);
  mkdirSync(base, { recursive: true });
  if (existsSync(target)) {
    const files = z
      .array(
        z.object({ file: z.string().regex(/^\d{4}\.webp$/), sha: z.string() }),
      )
      .min(2)
      .parse(json(join(target, "index.json")));
    if (
      !files.every((f) => digest(readFileSync(join(target, f.file))) === f.sha)
    )
      throw Error("Cached frames failed integrity check");
    return { target, count: files.length, cached: true };
  }
  const temp = mkdtempSync(join(base, "work-"));
  try {
    execFileSync(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-i",
        input,
        "-an",
        "-vf",
        "fps=" + fps + ",scale=min(1920\\,iw):-2",
        "-c:v",
        "libwebp",
        "-quality",
        "86",
        "-frames:v",
        "601",
        "-f",
        "image2",
        join(temp, "%04d.webp"),
      ],
      { timeout: 240000 },
    );
    const names = readdirSync(temp).sort();
    if (names.length < 2 || names.length > 600)
      throw Error("Trim to 2–600 frames or adjust fps");
    save(
      join(temp, "index.json"),
      names.map((file) => ({
        file,
        sha: digest(readFileSync(join(temp, file))),
      })),
    );
    renameSync(temp, target);
    return { target, count: names.length, cached: false };
  } finally {
    if (existsSync(temp)) rmSync(temp, { recursive: true, force: true });
  }
}
