import { apiJson, guard, listLeads } from "../../../../lib/studio/platform/v1";

/** Read-only, scope leads:read (contacts need leads:contacts). Mutating methods are not exported, so they answer 405. */
export async function GET(r: Request) {
  const g = guard(r, "leads:read");
  if ("res" in g) return g.res;
  return apiJson(listLeads(new URL(r.url).searchParams, g.key.scopes.includes("leads:contacts")));
}
