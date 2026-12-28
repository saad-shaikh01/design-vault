import { ownerGet, ownerPost } from "../../../../lib/studio/api/route";
import { inboxGet, inboxPost } from "../../../../lib/studio/inbox/api";

export const GET = (r: Request) => ownerGet(r, inboxGet);
export const POST = (r: Request) => ownerPost(r, inboxPost);
