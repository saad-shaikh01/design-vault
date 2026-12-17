import { expect, test } from "vitest";
import { csv } from "../lib/studio/discovery";
import { profile, duplicate } from "../lib/studio/model";
import { site } from "../lib/studio/site";
import { summarize } from "../lib/studio/audit";
test("imports quoted records, leaves unknown websites unknown and rejects malformed input", () => {
  const [a, b] = csv(
    'name,services,phone\r\n"A, LLC","Windows,\nDoors",+1 222 555 0198\r\nA,Doors,12225550198',
  );
  expect(a.services).toContain("\n");
  expect(a.state).toBe("Unknown");
  expect(duplicate(a, b)).toBe(true);
  expect(() => csv("name,website\na,javascript:alert(1)")).toThrow();
  expect(() => csv('name\n"a')).toThrow();
});
test("renders profile facts as text and preserves demo-only form behavior", () => {
  const p = profile.parse({
    name: "Company <script>",
    website: "https://example.org",
    state: "Missing",
  });
  expect(p.state).toBe("Existing");
  const html = site(
    p,
    {
      reference: "a",
      headline: p.name,
      intro: "Demo",
      cta: "Book",
      art: "",
      style: "Bold",
      accent: "#000000",
    },
    "contact",
    (k) => k,
  );
  expect(html).not.toContain("<script>");
  expect(html).toContain("Nothing is submitted");
});
test("audit reports measured failures only", () => {
  const result = summarize(
    {
      categories: {
        performance: { score: 0.8 },
        seo: { score: 1 },
        accessibility: { score: 1 },
      },
      audits: {
        "image-alt": { title: "Missing alt text", score: 0 },
        viewport: { title: "Viewport", score: 1 },
      },
    },
    "mobile",
  );
  expect(result.metrics.performance).toBe(80);
  expect(result.findings).toEqual(["mobile · Missing alt text"]);
});
