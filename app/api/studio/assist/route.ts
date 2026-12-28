import { ownerGet, ownerPost } from "../../../../lib/studio/api/route";
import { assistGet, assistPost } from "../../../../lib/studio/assist/api";

export const GET = (r: Request) => ownerGet(r, assistGet);
export const POST = (r: Request) => ownerPost(r, (b) => assistPost(b));
