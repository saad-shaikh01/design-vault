import { ownerGet, ownerPost, originOf } from "../../../../lib/studio/api/route";
import { portalGet, portalPost } from "../../../../lib/studio/portal/api";

export const GET = (r: Request) => ownerGet(r, (q) => portalGet(q, originOf(r)));
export const POST = (r: Request) => ownerPost(r, portalPost);
