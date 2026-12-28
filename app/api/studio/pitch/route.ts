import { z } from "zod";
import { operator } from "../../../../lib/studio/auth";
import { limited, localPost } from "../../../../lib/studio/http";
import { fail, json } from "../../../../lib/studio/api/common";
import { originOf } from "../../../../lib/studio/api/route";
import { pitchOp, pitchState, uploadVideo } from "../../../../lib/studio/pitch/api";
import { MAX_VIDEO_BYTES } from "../../../../lib/studio/pitch/media";

/** Owner-only pitch controls: analytics, link options, walkthrough video and hosted demos. */
export async function GET(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    return json(pitchState(z.uuid().parse(new URL(r.url).searchParams.get("lead"))));
  } catch (e) {
    return fail(e);
  }
}
export async function POST(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    localPost(r);
    if ((r.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
      const f = await (await limited(r, MAX_VIDEO_BYTES + 200_000)).formData();
      const file = f.get("video");
      if (!(file instanceof File)) throw Error("Choose a video file");
      return json(uploadVideo(z.uuid().parse(f.get("id")), file.name, new Uint8Array(await file.arrayBuffer())));
    }
    const b = await (await limited(r, 20_000)).json();
    if (!b || typeof b !== "object") throw Error("Invalid request");
    return json(await pitchOp(String(b.op), b, { origin: originOf(r) }));
  } catch (e) {
    return fail(e);
  }
}
