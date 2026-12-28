import { ownerDownload } from "../../../../../lib/studio/portal/owner-files";

export const GET = (r: Request) => ownerDownload(r);
