import { ownerGet, ownerPost } from "../../../../lib/studio/api/route";
import { sequencesGet, sequencesPost } from "../../../../lib/studio/sequences/api";

export const GET = (r: Request) => ownerGet(r, sequencesGet);
export const POST = (r: Request) => ownerPost(r, sequencesPost);
