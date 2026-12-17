import { test, expect, vi, beforeAll, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import { profile, type Snapshot } from "../lib/studio/model";
import { websiteCopy, pitchCopy } from "../lib/studio/ai";
import { dataset, task, normalize } from "../lib/studio/apify";
import { usage, reserve } from "../lib/studio/usage";
import { allowedAddress, localReports } from "../lib/studio/local-audit";
import { add, get } from "../lib/studio/store";
const p = profile.parse({
  name: "Good Neighbour",
  email: "sales@example.org",
  industry: "Roofing",
});
beforeAll(() => {
  process.env.STUDIO_DIR = "exports/provider-test-" + randomUUID();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
test("monthly limits count failures and reject oversized reservations", () => {
  vi.stubEnv("STUDIO_RATES", '{"places":{"cap":2,"free":1}}');
  reserve("places")();
  reserve("places");
  expect(() => reserve("places")).toThrow(/limit/);
  expect(usage().items.find((i) => i.service === "places")).toMatchObject({
    attempts: 2,
    completed: 1,
    estimated: 0.035,
    remaining: 0,
  });
});
test("private targets and link-local addresses are rejected", async () => {
  for (const ip of [
    "0.0.0.0",
    "10.0.0.1",
    "127.0.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "::1",
    "::ffff:127.0.0.1",
  ])
    expect(allowedAddress(ip)).toBe(false);
  expect(allowedAddress("8.8.8.8")).toBe(true);
  await expect(localReports("https://127.0.0.1/")).rejects.toThrow(/public/);
});
test("Apify imports common business fields and maps each result once", async () => {
  vi.stubEnv("APIFY_TOKEN", "fake");
  const row = {
    title: "North Place",
    categoryName: "Dental",
    phone: "555 223 4890",
    website: "example.com",
    reviewsCount: 82,
    totalScore: 4.7,
  };
  const mock = vi
    .fn()
    .mockResolvedValue(
      Response.json([row, { name: "Bad", website: "javascript:alert(1)" }]),
    );
  vi.stubGlobal("fetch", mock);
  const page = await dataset({ dataset: "fixture" });
  expect(page.results).toHaveLength(1);
  expect(page.results[0]).toMatchObject({
    state: "Existing",
    website: "https://example.com",
    reviews: 82,
  });
  expect(mock.mock.calls[0][0]).not.toContain("fake");
  const ids = add(page.results.map((r) => profile.parse(r)));
  expect(get(ids[0]).profile.name).toBe("North Place");
  expect(add(normalize([row]))).toHaveLength(0);
  await expect(dataset({ dataset: "../secrets" })).rejects.toThrow();
  expect(mock).toHaveBeenCalledTimes(1);
});
test("saved task run and status do not rerun a pending actor", async () => {
  vi.stubEnv("APIFY_TOKEN", "fake");
  vi.stubEnv("APIFY_TASK_ID", "roofing");
  const mock = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ data: { id: "abc", status: "RUNNING" } }),
    )
    .mockResolvedValueOnce(
      Response.json({
        data: { id: "abc", status: "SUCCEEDED", defaultDatasetId: "def" },
      }),
    );
  vi.stubGlobal("fetch", mock);
  await task(true);
  await expect(task(true)).rejects.toThrow(/Refresh/);
  expect((await task(false)).defaultDatasetId).toBe("def");
  expect(mock.mock.calls.map((c) => c[1].method)).toEqual(["POST", "GET"]);
});
test("four providers generate reviewed copy without sending contact details", async () => {
  const response = {
    headline: "Roofing",
    intro: "Contact our team.",
    cta: "Enquire",
  };
  const content = JSON.stringify(response);
  for (const id of ["gemini", "groq", "openai", "ollama"] as const) {
    vi.stubEnv(id.toUpperCase() + "_API_KEY", "fake");
    const mock = vi
      .fn()
      .mockResolvedValue(
        Response.json(
          id === "gemini"
            ? { candidates: [{ content: { parts: [{ text: content }] } }] }
            : id === "ollama"
              ? { message: { content } }
              : { choices: [{ message: { content } }] },
        ),
      );
    vi.stubGlobal("fetch", mock);
    expect(await websiteCopy(id, p, "Minimal")).toEqual(response);
    expect(mock.mock.calls[0][1].body).not.toContain(p.email);
  }
});
test("pitch only sends approved facts and records token costs", async () => {
  vi.stubEnv(
    "STUDIO_RATES",
    '{"groq":{"inputPerMillion":1,"outputPerMillion":2}}',
  );
  vi.stubEnv("GROQ_API_KEY", "fake");
  const mock = vi
    .fn()
    .mockResolvedValue(
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                subject: "Your website",
                body: "Could we talk?",
              }),
            },
          },
        ],
        usage: { prompt_tokens: 40, completion_tokens: 80 },
      }),
    );
  vi.stubGlobal("fetch", mock);
  const snapshot = {
    profile: p,
    demo: { headline: "Roof", cta: "Book" },
    token: "private-token",
  } as Snapshot;
  await pitchCopy("groq", snapshot, "Email");
  expect(mock.mock.calls[0][1].body).not.toContain("private-token");
  expect(usage().items.find((i) => i.service === "groq")).toMatchObject({
    input: 40,
    output: 80,
  });
});
test("missing credentials fail before making a request", async () => {
  vi.stubEnv("GEMINI_API_KEY", "");
  const mock = vi.fn();
  vi.stubGlobal("fetch", mock);
  await expect(websiteCopy("gemini", p, "Bold")).rejects.toThrow(
    /GEMINI_API_KEY/,
  );
  expect(mock).not.toHaveBeenCalled();
});
