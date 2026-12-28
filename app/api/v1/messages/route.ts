import { apiJson, guard, listMessages } from "../../../../lib/studio/platform/v1";

/** Scope messages:read. Metadata only: never message text or recipients. */
export async function GET(r: Request) {
  const g = guard(r, "messages:read");
  if ("res" in g) return g.res;
  return apiJson(listMessages(new URL(r.url).searchParams));
}
