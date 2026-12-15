import { expect, test } from "vitest";
import { manifest, url } from "../lib/model";
const base = {
  schemaVersion: 1,
  id: "REA-001",
  version: "1.0.0",
  status: "draft",
  name: "A",
  industry: "real-estate",
  niche: "homes",
  styles: ["minimal"],
  theme: "light",
  layout: "grid",
  layoutFile: "layouts/Main.tsx",
  pages: [{ path: "/", file: "pages/Home.tsx", sections: [] }],
  sections: [],
  dependencies: [],
  sourceLicense: "owned",
};
test("valid manifest and nested preview", () => {
  expect(manifest.parse(base)).toEqual(base);
  expect(url(base.id, "/about/team")).toBe("/preview/REA-001/about/team");
});
test.each([
  { id: "../bad" },
  { pages: [] },
  { layoutFile: "../Other.tsx" },
  { pages: [...base.pages, ...base.pages] },
  { pages: [{ ...base.pages[0], sections: ["missing"] }] },
])("rejects %j", (invalid) => {
  expect(manifest.safeParse({ ...base, ...invalid }).success).toBe(false);
});
