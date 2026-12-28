import { apiJson, guard } from "../../../../lib/studio/platform/v1";

/** Which key is calling and what it may read. Needs a valid key (no particular scope). */
export async function GET(r: Request) {
  const g = guard(r);
  if ("res" in g) return g.res;
  return apiJson({ keyId: g.key.id, scopes: g.key.scopes, version: 1 });
}
