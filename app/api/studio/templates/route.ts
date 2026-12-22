import { ownerGet, ownerPost } from "../../../../lib/studio/api/route";
import { templatesGet, templatesPost } from "../../../../lib/studio/messaging/api";

export const GET = (r: Request) => ownerGet(r, () => templatesGet());
export const POST = (r: Request) => ownerPost(r, (b) => templatesPost(b));
