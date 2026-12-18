import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const directory = fileURLToPath(
  new URL("../research/motion/", import.meta.url),
);
const entry = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{1,48}$/),
  tags: z
    .array(
      z
        .string()
        .max(40)
        .regex(/^[\p{L}\p{N}]+$/u),
    )
    .min(1)
    .max(32),
  sources: z
    .array(z.url({ protocol: /^https$/ }))
    .max(8)
    .default([]),
  beats: z.string().trim().min(1).max(700),
  assets: z.string().trim().min(1).max(400),
  method: z.string().trim().min(1).max(500),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
type Entry = z.infer<typeof entry>;
function sourceKey(value: string) {
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash)
    throw Error("Use public sources without credentials, query or fragment");
  return url.href.replace(/\/$/, "");
}
async function catalog() {
  const cards: Entry[] = [];
  const seen = new Set<string>();
  for (const file of (await readdir(directory))
    .filter((f) => f.endsWith(".json"))
    .sort()) {
    const card = entry.parse(
      JSON.parse(await readFile(join(directory, file), "utf8")),
    );
    if (file !== card.id + ".json")
      throw Error("ID must match filename: " + file);
    for (const key of [card.sha256, ...card.sources.map(sourceKey)]) {
      if (seen.has(key)) throw Error("Duplicate reference in " + file);
      seen.add(key);
    }
    cards.push(card);
  }
  return cards;
}
async function digest(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
function select(cards: Entry[], query: string) {
  const words = new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu));
  const sorted = cards
    .map((card) => ({
      card,
      score: new Set(
        card.tags
          .map((tag) => tag.toLowerCase())
          .filter((tag) => words.has(tag)),
      ).size,
    }))
    .sort((a, b) => b.score - a.score);
  const best = sorted[0];
  if (!best?.score)
    return {
      match: null,
      reason: "No product match. Plan original motion from the buyer journey.",
    };
  const ties = sorted.filter((item) => item.score === best.score);
  if (ties.length > 1)
    return {
      match: null,
      candidates: ties.map((item) => item.card.id).slice(0, 5),
    };
  return summary(best.card);
}
function summary({ id, beats, assets, method }: Entry) {
  return {
    match: id,
    observedSeconds: beats,
    appearance: assets,
    suggestedMethod: method,
  };
}
async function run([command, ...args]: string[]) {
  const cards = await catalog();
  if (command === "--id" && args.length === 1) {
    const card = cards.find((c) => c.id === args[0]);
    if (!card) throw Error("Unknown motion ID");
    return summary(card);
  }
  if (command === "--source" && args.length === 1) {
    const key = sourceKey(args[0]);
    const match = cards.find((c) =>
      c.sources.some((s) => sourceKey(s) === key),
    );
    return match ? summary(match) : { match: null };
  }
  if (
    (command === "--check" && args.length === 1) ||
    (command === "--save" && args.length === 2)
  ) {
    const sha256 = await digest(args[0]);
    const match = cards.find((c) => c.sha256 === sha256);
    if (match || command === "--check")
      return { sha256, match: match?.id ?? null };
    const draft = entry
      .omit({ sha256: true })
      .parse(JSON.parse(await readFile(args[1], "utf8")));
    const keys = draft.sources.map(sourceKey);
    if (
      new Set(keys).size !== keys.length ||
      cards.some((c) => c.sources.some((s) => keys.includes(sourceKey(s))))
    )
      throw Error("Source already catalogued. Review the existing entry.");
    const file = join(directory, draft.id + ".json");
    await writeFile(
      file,
      JSON.stringify({ ...draft, sha256 }, null, 2) + "\n",
      { flag: "wx" },
    );
    return { saved: draft.id, sha256 };
  }
  if (!command?.trim() || command.startsWith("--"))
    throw Error(
      "Expected a brief, --id ID, --source URL, --check FILE or --save FILE NOTES.json",
    );
  return select(cards, [command, ...args].join(" "));
}
run(process.argv.slice(2))
  .then((result) => console.log(JSON.stringify(result)))
  .catch((error: unknown) => {
    console.error(
      JSON.stringify({
        error: error instanceof Error ? error.message : "Motion lookup failed",
      }),
    );
    process.exitCode = 1;
  });
