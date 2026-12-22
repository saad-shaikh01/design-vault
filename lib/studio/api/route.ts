import { operator } from "../auth";
import { limited, localPost } from "../http";
import { fail, json } from "./common";

export const originOf = (r: Request) =>
  process.env.STUDIO_ORIGIN?.replace(/\/$/, "") || new URL(r.url).origin;

/** Owner-only JSON route: auth, error mapping, and for POST the same-origin check and body limit. */
export async function ownerGet(r: Request, fn: (q: URLSearchParams) => unknown) {
  if (!operator(r)) return json({}, 401);
  try {
    return json(await fn(new URL(r.url).searchParams));
  } catch (e) {
    return fail(e);
  }
}
export async function ownerPost(
  r: Request,
  fn: (b: Record<string, unknown>, origin: string) => unknown,
) {
  if (!operator(r)) return json({}, 401);
  try {
    localPost(r);
    const b = await (await limited(r, 100_000)).json();
    if (!b || typeof b !== "object") throw Error("Invalid request");
    return json(await fn(b as Record<string, unknown>, originOf(r)));
  } catch (e) {
    return fail(e);
  }
}
