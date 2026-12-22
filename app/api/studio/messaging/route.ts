import { ownerGet, ownerPost } from "../../../../lib/studio/api/route";
import { messagingGet, messagingPost } from "../../../../lib/studio/messaging/api";

export const GET = (r: Request) => ownerGet(r, () => messagingGet());
export const POST = (r: Request) => ownerPost(r, (b, o) => messagingPost(b, o));
