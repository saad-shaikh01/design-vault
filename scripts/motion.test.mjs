import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
function call(dir, ...args) {
  const result = spawnSync(
    process.execPath,
    [join(dir, "scripts/motion.ts"), ...args],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}
test("one compact profile, no raw catalog or source links", () => {
  for (const [keyword, id] of Object.entries({
    kebab: "ember",
    chai: "theora",
    oud: "fragrance",
    "iced CAFÉ": "coffee",
    cookies: "melt",
  })) {
    const result = call(root, keyword);
    assert.equal(result.match, id);
    assert.deepEqual(Object.keys(result), [
      "match",
      "observedSeconds",
      "appearance",
      "suggestedMethod",
    ]);
  }
});
test("unknown and ambiguous products do not silently pick a theme", () => {
  assert.equal(call(root, "luxury hotel").match, null);
  assert.deepEqual(call(root, "coffee and cookies").candidates, [
    "coffee",
    "melt",
  ]);
  assert.equal(call(root, "--id", "melt").match, "melt");
});
test("offline source aliases", () => {
  for (const url of [
    "https://pin.it/1hTZGZM6D",
    "https://www.pinterest.com/pin/1086000897683087422",
  ]) {
    assert.equal(call(root, "--source", url).match, "coffee");
  }
});
test("ingestion validates, deduplicates and preserves existing files", async (t) => {
  const dir = await mkdtemp(join(root, ".motion-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "scripts"));
  await cp(join(root, "scripts/motion.ts"), join(dir, "scripts/motion.ts"));
  await mkdir(join(dir, "research/motion"), { recursive: true });
  const file = join(dir, "test.bin"),
    notes = join(dir, "notes.json");
  await writeFile(file, "first");
  const save = () => call(dir, "--save", file, notes);
  assert.equal(call(dir, "--check", file).match, null);
  await writeFile(notes, JSON.stringify({ id: "../escape" }));
  assert.throws(save, /invalid_format/);
  const draft = {
    id: "ring",
    tags: ["opal"],
    beats: "Rotate",
    assets: "Stone",
    method: "Orbit",
  };
  await writeFile(notes, JSON.stringify(draft));
  assert.equal(save().saved, "ring");
  assert.equal(save().match, "ring");
  assert.equal(call(dir, "opal").match, "ring");
  await writeFile(file, "second");
  assert.throws(save, /EEXIST/);
  assert.equal(call(dir, "--check", file).match, null);
});
