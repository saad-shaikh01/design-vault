import { operator } from "../../../../lib/studio/auth";
import { localPost } from "../../../../lib/studio/http";
import { fail, json } from "../../../../lib/studio/api/common";
import { act, count, feed, state } from "../../../../lib/studio/notify/api";

/** GET: centre and settings. ?count=1: unread number only. ?feed=1: browser alerts for an open tab. */
export async function GET(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    const q = new URL(r.url).searchParams;
    if (q.get("feed")) return json(feed());
    if (q.get("count")) return json(count());
    return json(state());
  } catch (e) {
    return fail(e);
  }
}
export async function POST(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    localPost(r);
    return json(act(await r.json().catch(() => ({}))));
  } catch (e) {
    return fail(e);
  }
}
