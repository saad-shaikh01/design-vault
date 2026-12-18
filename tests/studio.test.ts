import { test, expect } from "vitest";
import sharp from "sharp";
import { brief, examples } from "../scripts/studio/plan";
import { prepare, recipe } from "../scripts/studio/assets";
import { score } from "../scripts/studio/audit";
import { beat, assemble } from "../scripts/studio/kit/timeline";
import { orbit, explode } from "../scripts/studio/kit/effects";
import dunk from "../research/studio/dunk.json";
import shots from "../research/studio/dunk-assets.json";
test("story, route and explicit business exception", () => {
  expect(brief.safeParse(dunk).success).toBe(true);
  expect(brief.safeParse({ ...dunk, story: [dunk.story[0]] }).success).toBe(
    false,
  );
  expect(
    brief.safeParse({ ...dunk, story: [...dunk.story, dunk.story[0]] }).success,
  ).toBe(false);
  expect(
    brief.safeParse({
      ...dunk,
      story: [dunk.story[0]],
      routes: ["/"],
      exception: "Single event invitation",
    }).success,
  ).toBe(true);
  expect(examples("sticky")).toHaveLength(2);
});
test("camera, depth and assembly sample deterministically in reverse", () => {
  expect(beat(-1, 0, 1)).toBe(0);
  expect(beat(1.2, 0, 1)).toBe(1);
  expect(assemble(0.4, 3, 0).land).toBe(1);
  expect(assemble(0.4, 3, 2).land).toBe(0);
  expect(assemble(0, 3, 0).land).toBe(0);
  expect(orbit(0.25, 4).x).toBeCloseTo(4);
  expect(explode(0.5, [1, 2, 3])).toBe("translate3d(0.5px,1px,1.5px)");
});
test("a blocker or weak asset cannot be averaged away", () => {
  const high = {
    hash: "a".repeat(64),
    notes: "review",
    assets: 100,
    direction: 100,
    motion: 100,
    typography: 100,
    responsive: 100,
    performance: 100,
    blockers: [],
  };
  expect(score(high).passed).toBe(true);
  expect(score({ ...high, blockers: ["clipped"] }).passed).toBe(false);
  expect(score({ ...high, assets: 75 }).passed).toBe(false);
  expect(score({ ...high, assets: 80, motion: 80, direction: 80 }).passed).toBe(
    false,
  );
});
test("reject flat, undersized, oversized and opaque cutouts", async () => {
  const shot = recipe.parse(shots)[0];
  const flat = await sharp({
    create: { width: 630, height: 630, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  await expect(prepare(flat, shot)).rejects.toThrow("empty");
  await expect(prepare(flat, shot, [0, 0, 40, 40])).rejects.toThrow(
    "resolution",
  );
  const input = await sharp("public/templates/COO-001/gold.webp")
    .flatten()
    .png()
    .toBuffer();
  await expect(prepare(input, shot)).rejects.toThrow("alpha");
  await expect(
    prepare(input, { ...shot, transparent: false, maxKB: 1 }),
  ).rejects.toThrow("budget");
});

import { liquidWipe, frameProduct, scatter } from "../scripts/studio/kit/scene";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  cpSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
test("shader time, particles and camera framing", () => {
  const wipe = liquidWipe("start", "end");
  wipe.seek(1.5);
  expect(wipe.options.uniforms.progress.value).toBe(1);
  expect(scatter(0.5, 2, 12)).toEqual(scatter(0.5, 2, 12));
  let x = 0;
  frameProduct(
    {
      position: {
        set(n) {
          x = n;
        },
      },
      lookAt() {},
    },
    0.5,
    4,
    1,
  );
  expect(x).toBeCloseTo(4);
});
test("new draft is resumable, feedback persists and existing code survives", () => {
  const dir = mkdtempSync(join(process.cwd(), ".studio-test-"));
  try {
    for (const path of ["scripts", "lib", "research", "package.json"])
      cpSync(path, join(dir, path), { recursive: true });
    mkdirSync(join(dir, "templates"));
    const run = (...args: string[]) =>
      execFileSync(
        process.execPath,
        ["--import", "tsx", "scripts/studio/main.ts", ...args],
        { cwd: dir, encoding: "utf8" },
      );
    run("prefer", "Hard side lighting");
    run("prefer", "Hard side lighting");
    run("start", "research/studio/dunk.json");
    const file = join(
      dir,
      "templates/cookies/dunk-club/animations/timeline.ts",
    );
    writeFileSync(file, "// user edit");
    expect(run("start", "research/studio/dunk.json")).toContain(
      '"match":"melt"',
    );
    expect(readFileSync(file, "utf8")).toBe("// user edit");
    const prefs = JSON.parse(
      readFileSync(join(dir, "research/preferences.json"), "utf8"),
    );
    expect(
      prefs.prefer.filter((v: string) => v === "Hard side lighting"),
    ).toHaveLength(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 45000);

import { processShots, digest } from "../scripts/studio/assets";
import { vi } from "vitest";
test("invalid first shot falls back to a second and caches the result", async () => {
  const dir = mkdtempSync(join(process.cwd(), ".studio-test-"));
  try {
    const file = join(dir, "recipe.json");
    const flat = join(dir, "bad.png");
    await sharp({
      create: { width: 650, height: 650, channels: 3, background: "red" },
    })
      .png()
      .toFile(flat);
    const src = "public/templates/COO-001/gold.webp";
    const shot = { ...shots[0], sources: [{ file: flat }, { file: src }] };
    writeFileSync(file, JSON.stringify([shot]));
    await processShots(file, dir);
    const ok = readFileSync(join(dir, "gold.webp"));
    expect((await sharp(ok).metadata()).width).toBe(627);
    writeFileSync(
      file,
      JSON.stringify([{ ...shot, sources: [{ file: flat }] }]),
    );
    await expect(processShots(file, dir)).rejects.toThrow("Rejected");
    expect(readFileSync(join(dir, "gold.webp")).equals(ok)).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 15000);
test("optional provider is opt-in and returns cached responses without additional calls", async () => {
  const dir = mkdtempSync(join(process.cwd(), ".studio-test-"));
  const file = join(dir, "recipe.json");
  const prompt = "Test fixture " + digest(dir);
  const shot = { ...shots[0], prompt, sources: [] };
  writeFileSync(file, JSON.stringify([shot]));
  const response = vi.fn(async () =>
    Response.json({
      data: [
        {
          b64_json: readFileSync("public/templates/COO-001/gold.webp").toString(
            "base64",
          ),
        },
      ],
    }),
  );
  vi.stubGlobal("fetch", response);
  vi.stubEnv("OPENAI_API_KEY", "");
  try {
    await expect(processShots(file, dir)).rejects.toThrow("supply");
    await expect(processShots(file, dir, true)).rejects.toThrow(
      "OPENAI_API_KEY",
    );
    expect(response).not.toHaveBeenCalled();
    vi.stubEnv("OPENAI_API_KEY", digest(dir));
    await processShots(file, dir, true);
    await processShots(file, dir, true);
    expect(response).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  }
}, 15000);
