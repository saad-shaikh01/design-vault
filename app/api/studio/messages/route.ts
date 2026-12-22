import { ownerGet, ownerPost } from "../../../../lib/studio/api/route";
import { messagesGet, messagesPost } from "../../../../lib/studio/messaging/api";

export const GET = (r: Request) => ownerGet(r, messagesGet);
export const POST = (r: Request) => ownerPost(r, messagesPost);
