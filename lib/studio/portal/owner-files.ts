import { deny, operator } from "../auth";
import { limited, localPost } from "../http";
import { fail, json } from "../api/common";
import { disposition } from "./files";
import { fileOf, readFile, uploadRequestLimit } from "./uploads";
import { portalUpload } from "./api";

/** Owner-only: upload a final file. */
export async function ownerUpload(r: Request) {
  if (!operator(r)) return deny(r);
  try {
    localPost(r);
    const form = await (await limited(r, uploadRequestLimit())).formData();
    return json(await portalUpload(form));
  } catch (e) {
    return fail(e);
  }
}
/** Owner-only: download any file of any project, held or not. */
export async function ownerDownload(r: Request) {
  if (!operator(r)) return new Response(deny(r).status === 403 ? "Not allowed for your role" : "Sign in as owner", { status: deny(r).status });
  const q = new URL(r.url).searchParams;
  const f = fileOf(q.get("project") ?? "", q.get("file") ?? "");
  const data = f && (await readFile(f));
  if (!f || !data) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(data), {
    headers: {
      "Content-Type": f.mime,
      "Content-Disposition": disposition(f.name),
      "Content-Length": String(data.length),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}
