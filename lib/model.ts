import { z } from "zod";
const word = z.string().trim().min(1);
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const file = z.string().regex(/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.tsx$/);
export const manifest = z
  .strictObject({
    schemaVersion: z.literal(1),
    id: z.string().regex(/^[A-Z]{3}-[0-9]{3,}$/),
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    status: z.enum(["draft", "published", "retired"]),
    name: word,
    industry: slug,
    niche: slug,
    styles: z.array(slug).min(1),
    theme: slug,
    layout: slug,
    layoutFile: file,
    pages: z.array(
      z.strictObject({
        path: z
          .string()
          .regex(
            /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/,
          ),
        file,
        sections: z.array(slug),
      }),
    ),
    sections: z.array(z.strictObject({ key: slug, type: slug, file })),
    components: z
      .array(z.strictObject({ key: slug, file, section: slug }))
      .optional(),
    dependencies: z.array(word),
    sourceLicense: word,
  })
  .superRefine((m, c) => {
    const routes = new Set(m.pages.map((p) => p.path)),
      keys = new Set(m.sections.map((s) => s.key));
    if (!routes.has("/") || routes.size !== m.pages.length)
      c.addIssue({
        code: "custom",
        message: "Expected unique routes including /",
      });
    if (
      m.components?.some((x) => !keys.has(x.section)) ||
      new Set(m.components?.map((x) => x.key)).size !==
        (m.components?.length ?? 0)
    )
      c.addIssue({ code: "custom", message: "Invalid component reference" });
    if (keys.size !== m.sections.length)
      c.addIssue({ code: "custom", message: "Duplicate section key" });
    for (const page of m.pages)
      for (const key of page.sections)
        if (!keys.has(key))
          c.addIssue({ code: "custom", message: "Unknown section " + key });
  });
const group = z.record(
  z.string().regex(/^[a-z][a-z0-9-]*$/),
  word.regex(/^[a-zA-Z0-9.,% ()/-]+$/),
);
export const tokens = z.strictObject({
  colors: z.record(
    z.string().regex(/^[a-z][a-z0-9-]*$/),
    z.string().regex(/^#[\da-f]{6}$/i),
  ),
  fonts: group,
  typography: group.optional(),
  spacing: group.optional(),
  grid: group.optional(),
  breakpoints: group.optional(),
  motion: group.optional(),
  radius: group.optional(),
});
export type Entry = z.infer<typeof manifest> & {
  folder: string;
  tokens: z.infer<typeof tokens>;
  thumbnail: string | null;
};
export const url = (id: string, path = "/") =>
  "/preview/" + id + (path === "/" ? "" : path);
export const asset = (id: string, path: string) =>
  "/templates/" + id + "/" + path;

export function variables(groups: Entry["tokens"]) {
  return Object.fromEntries(
    Object.entries(groups).flatMap(([group, values]) =>
      Object.entries(values).map(([key, value]) => [
        "--" + group + "-" + key,
        value,
      ]),
    ),
  ) as Record<`--${string}`, string>;
}
