import { apiJson, guard, oneLead } from "../../../../../lib/studio/platform/v1";

export async function GET(r: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(r, "leads:read");
  if ("res" in g) return g.res;
  const lead = oneLead((await ctx.params).id, g.key.scopes.includes("leads:contacts"));
  return lead ? apiJson({ data: lead }) : apiJson({ error: "Not found" }, 404);
}
