import { z } from "zod";
import { link, profile } from "./model";
import { reserve } from "./usage";
import { db } from "./store";
import { limited } from "./http";
const identifier = z
  .string()
  .trim()
  .regex(
    /^[a-zA-Z0-9_-]{1,100}(~[a-zA-Z0-9_-]{1,100})?$/,
    "Enter a valid Apify ID",
  );
const jobs = z.object({
  id: identifier,
  status: z.string(),
  defaultDatasetId: identifier.optional(),
  usageTotalUsd: z.number().nullable().optional(),
});
export function apifyConfig() {
  const task = process.env.APIFY_TASK_ID || "";
  const last = db()
    .prepare("SELECT value FROM studio_settings WHERE name='apify'")
    .get() as { value: string } | undefined;
  return {
    token: !!process.env.APIFY_TOKEN,
    task,
    run: last ? jobs.parse(JSON.parse(last.value)) : null,
  };
}
async function remote(path: string, method = "GET") {
  const token = process.env.APIFY_TOKEN;
  const done = reserve("apify");
  const res = await fetch("https://api.apify.com/v2/" + path, {
    method,
    redirect: "error",
    headers: token ? { Authorization: "Bearer " + token } : {},
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok)
    throw Error(
      "Apify returned " + res.status + ". Check access, ID and account limits.",
    );
  const parsed = await (await limited(res, 8_000_000)).json();
  done();
  return parsed;
}
let requestingTask = false;
export async function task(start: boolean) {
  if (requestingTask) throw Error("A task request is already in progress");
  requestingTask = true;
  try {
    return await requestTask(start);
  } finally {
    requestingTask = false;
  }
}
async function requestTask(start: boolean) {
  const c = apifyConfig();
  if (!c.token) throw Error("Set APIFY_TOKEN to manage a saved task");
  if (!start && !c.run) throw Error("No saved run");
  if (
    start &&
    c.run &&
    !["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"].includes(c.run.status)
  )
    throw Error("Refresh the current run first");
  const path = start
    ? "actor-tasks/" + identifier.parse(c.task) + "/runs"
    : "actor-runs/" + c.run!.id;
  const run = jobs.parse((await remote(path, start ? "POST" : "GET")).data);
  db()
    .prepare(
      "INSERT OR REPLACE INTO studio_settings(name,value) VALUES('apify',?)",
    )
    .run(JSON.stringify(run));
  return run;
}
function pick(row: Record<string, unknown>, ...keys: string[]) {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === "number" || (typeof v === "string" && v.trim()))
      return String(v).trim();
  }
  return "";
}
export function normalize(rows: unknown[], industry = "", city = "") {
  return rows.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const row = value as Record<string, unknown>;
    if (row.permanentlyClosed === true) return [];
    const website = pick(row, "website", "websiteUrl", "websiteUri", "web");
    const email =
      pick(row, "email", "businessEmail") ||
      (Array.isArray(row.emails) ? row.emails[0] : "");
    const url = link.safeParse(pick(row, "url", "googleMapsUrl"));
    const parsed = profile.safeParse({
      name: pick(row, "title", "name", "businessName"),
      industry: pick(row, "categoryName", "industry", "category") || industry,
      city: pick(row, "city", "municipality") || city,
      source: "Apify",
      placeId: pick(row, "placeId"),
      phone: pick(row, "phone", "phoneUnformatted", "phoneNumber"),
      website:
        website &&
        !/^https?:\/\//i.test(website) &&
        /^[\w.-]+\.[a-z]{2,}(?:\/|$)/i.test(website)
          ? "https://" + website
          : website,
      email: z.email().safeParse(email).data || "",
      reviews: pick(row, "reviewsCount", "userRatingCount", "reviewCount"),
      rating: pick(row, "totalScore", "rating", "stars"),
    });
    return parsed.success
      ? [
          {
            ...parsed.data,
            address: pick(row, "address", "formattedAddress").slice(0, 300),
            map: url.data || parsed.data.website,
          },
        ]
      : [];
  });
}
export async function dataset(input: unknown) {
  const q = z
    .object({
      dataset: identifier,
      offset: z.coerce.number().int().min(0).max(1e6).default(0),
      limit: z.coerce.number().int().min(1).max(100).default(25),
      industry: z.string().max(100).optional(),
      city: z.string().max(100).optional(),
    })
    .parse(input);
  const rows = z
    .array(z.unknown())
    .max(q.limit)
    .parse(
      await remote(
        `datasets/${q.dataset}/items?clean=true&format=json&offset=${q.offset}&limit=${q.limit}`,
      ),
    );
  return { results: normalize(rows, q.industry, q.city), total: rows.length };
}
