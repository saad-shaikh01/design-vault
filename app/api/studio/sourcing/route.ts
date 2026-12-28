import { deny, operator } from "../../../../lib/studio/auth";
import { limited, localPost } from "../../../../lib/studio/http";
import { fail, json } from "../../../../lib/studio/api/common";
import { ownerGet } from "../../../../lib/studio/api/route";
import { sourcingGet, sourcingPost } from "../../../../lib/studio/sourcing/api";

export const GET = (r: Request) => ownerGet(r, sourcingGet);
/** CSV text can be a few MB, so this route takes a larger body than the shared owner route. */
export async function POST(r: Request) {
  if (!operator(r)) return deny(r);
  try {
    localPost(r);
    const b = await (await limited(r, 6_000_000)).json();
    if (!b || typeof b !== "object") throw Error("Invalid request");
    return json(await sourcingPost(b as Record<string, unknown>));
  } catch (e) {
    return fail(e);
  }
}
