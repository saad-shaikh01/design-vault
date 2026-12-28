import { ownerGet, ownerPost, originOf } from "../../../../lib/studio/api/route";
import { billingGet, billingPost } from "../../../../lib/studio/billing/api";

export const GET = (r: Request) => ownerGet(r, (q) => billingGet(q, originOf(r)));
export const POST = (r: Request) => ownerPost(r, billingPost);
