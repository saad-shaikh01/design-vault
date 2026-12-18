import { createHash } from "node:crypto";
import {
  existsSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import sharp from "sharp";
import { z } from "zod";

const positive = z.number().int().positive();
const crop = z.tuple([
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
  positive,
  positive,
]);
export const recipe = z
  .array(
    z.strictObject({
      name: z.string().regex(/^[a-z0-9-]+$/),
      prompt: z.string().trim().min(20),
      sources: z
        .array(z.object({ file: z.string().min(1), crop: crop.optional() }))
        .max(3),
      transparent: z.boolean(),
      minWidth: positive,
      minHeight: positive,
      maxKB: positive,
    }),
  )
  .min(1);
type Shot = z.infer<typeof recipe>[number];
export const digest = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex");
export function atomic(file: string, data: string | Buffer) {
  const part = file + "." + process.pid + ".tmp";
  writeFileSync(part, data);
  renameSync(part, file);
}
export async function prepare(
  bytes: Buffer,
  shot: Shot,
  rect?: z.infer<typeof crop>,
) {
  let image = sharp(bytes, { limitInputPixels: 50000000 });
  if (rect) {
    const [left, top, width, height] = rect;
    image = image.extract({ left, top, width, height });
  }
  const { data, info } = await image
    .png()
    .toBuffer({ resolveWithObject: true });
  if (info.width < shot.minWidth || info.height < shot.minHeight)
    throw Error("insufficient native resolution");
  const stats = await sharp(data).stats();
  if (
    stats.entropy < 1.4 ||
    stats.channels.slice(0, 3).every((c) => c.stdev < 7)
  )
    throw Error("near-empty image");
  if (shot.transparent) {
    if (info.channels !== 4) throw Error("missing alpha");
    const alpha = await sharp(data).extractChannel("alpha").raw().toBuffer();
    const coverage =
      alpha.reduce((n, x) => n + Number(x > 100), 0) / alpha.length;
    if (coverage < 0.04 || coverage > 0.95) throw Error("invalid cutout");
  }
  for (const quality of [94, 87, 80]) {
    const out = await sharp(data).webp({ quality, effort: 5 }).toBuffer();
    if (out.length <= shot.maxKB * 1024)
      return { out, width: info.width, height: info.height, quality };
  }
  throw Error("byte budget exceeded");
}
async function generate(shot: Shot, attempt: number, issue: string) {
  const key = z.string().trim().min(1).parse(process.env.OPENAI_API_KEY);
  const prompt =
    shot.prompt +
    " Single subject, no grid. " +
    (issue ? "Correct the last rejection: " + issue : "");
  const file =
    ".studio/" +
    digest(JSON.stringify([prompt, shot.transparent, attempt])) +
    ".png";
  if (existsSync(file)) return readFileSync(file);
  for (let retry = 0; retry < 3; retry++) {
    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-image-1.5",
        prompt,
        size: "1536x1024",
        quality: "high",
        background: shot.transparent ? "transparent" : "opaque",
        output_format: "png",
        n: 1,
      }),
      signal: AbortSignal.timeout(240000),
    });
    if (res.status === 429 && retry < 2) {
      const wait = Number(res.headers.get("retry-after"));
      if (wait > 120)
        throw Error("Provider requested long cooldown. Resume later.");
      await delay(Math.max(2000 * 2 ** retry, 1000 * (wait || 0)));
      continue;
    }
    if (!res.ok) throw Error("Image provider returned " + res.status);
    const { data } = z
      .object({
        data: z.array(z.object({ b64_json: z.string().min(1) })).min(1),
      })
      .parse(await res.json());
    const bytes = Buffer.from(data[0].b64_json, "base64");
    atomic(file, bytes);
    return bytes;
  }
  throw Error("Retry limit");
}
export async function processShots(file: string, dest: string, paid = false) {
  const shots = recipe.parse(JSON.parse(readFileSync(file, "utf8")));
  if (new Set(shots.map((s) => s.name)).size !== shots.length)
    throw Error("duplicate shot");
  mkdirSync(dest, { recursive: true });
  mkdirSync(".studio", { recursive: true });
  if (paid && !process.env.OPENAI_API_KEY?.trim())
    throw Error("OPENAI_API_KEY required");
  for (const shot of shots) {
    const target = join(dest, shot.name + ".webp");
    const log = ".studio/" + digest(target) + ".json";
    const prior = existsSync(log)
      ? JSON.parse(readFileSync(log, "utf8"))
      : null;
    let issue = "",
      done = false;
    for (let i = 0; i < 3; i++) {
      const src = shot.sources[i];
      if (!src && !paid) break;
      const bytes = src
        ? existsSync(src.file)
          ? readFileSync(src.file)
          : null
        : await generate(shot, i, issue);
      if (!bytes) {
        issue = "missing input";
        continue;
      }
      const key = digest(JSON.stringify([shot, i, digest(bytes)]));
      if (
        prior?.key === key &&
        existsSync(target) &&
        digest(readFileSync(target)) === prior.sha256
      ) {
        done = true;
        break;
      }
      try {
        const { out, ...meta } = await prepare(bytes, shot, src?.crop);
        const record = JSON.stringify({
          target,
          key,
          sha256: digest(out),
          attempt: i + 1,
          ...meta,
          bytes: out.length,
        });
        atomic(target, out);
        atomic(log, record);
        console.log(record);
        done = true;
        break;
      } catch (err) {
        issue = err instanceof Error ? err.message : "invalid asset";
        console.error(
          JSON.stringify({ shot: shot.name, attempt: i + 1, issue }),
        );
      }
    }
    if (!done)
      throw Error(
        "Rejected " + shot.name + ": " + (issue || "supply original artwork"),
      );
  }
}
