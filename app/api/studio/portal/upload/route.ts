import { ownerUpload } from "../../../../../lib/studio/portal/owner-files";

export const POST = (r: Request) => ownerUpload(r);
