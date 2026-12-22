import { parseArgs } from "node:util";
import { randomUUID } from "node:crypto";
import { profile, states } from "../../lib/studio/model";
import { add, rebuildLeadIndex } from "../../lib/studio/store";

/**
 * Fixture generator: tsx scripts/studio/seed.ts --count 5000 [--dir .studio-seed]
 * Writes into STUDIO_DIR (or --dir). Use a throwaway directory, never the real database.
 */
const industries = [
  "Roofing",
  "Dental",
  "Bakery",
  "Gym",
  "Law",
  "Plumbing",
  "Salon",
];
const cities = [
  "Austin",
  "Leeds",
  "Karachi",
  "Denver",
  "Lisbon",
  "Perth",
  "Toronto",
];

export function fakeProfiles(count: number, tag = randomUUID().slice(0, 8)) {
  return Array.from({ length: count }, (_, i) =>
    profile.parse({
      name: `Seed ${tag} ${i}`,
      industry: industries[i % industries.length],
      city: cities[(i * 3) % cities.length],
      email: i % 3 ? `lead${i}-${tag}@example.org` : "",
      phone: i % 2 ? `+1555${String(i).padStart(7, "0")}` : "",
      website: i % 4 ? `https://seed-${tag}-${i}.example.org` : "",
      state: states[i % states.length],
      reviews: i % 120,
      rating: (i % 5) + 0.5 > 5 ? 5 : (i % 5) + 0.5,
      services: "Seed service " + (i % 9),
      source: "seed",
    }),
  );
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/studio/seed.ts")) {
  const { values } = parseArgs({
    options: {
      count: { type: "string", default: "5000" },
      dir: { type: "string" },
    },
  });
  if (values.dir) process.env.STUDIO_DIR = values.dir;
  const n = Number(values.count);
  if (!Number.isInteger(n) || n < 1 || n > 100000)
    throw Error("--count must be 1..100000");
  const ids = add(fakeProfiles(n), false);
  const t = Date.now();
  const indexed = rebuildLeadIndex();
  console.log(
    JSON.stringify({ added: ids.length, indexed, rebuildMs: Date.now() - t }),
  );
}
