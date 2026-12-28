import { deny, operator, principalOf } from "../../../lib/studio/auth";
import { opAllowed } from "../../../lib/studio/team/roles";
import { get, save, readAsset } from "../../../lib/studio/store";
import { limited, localPost, response } from "../../../lib/studio/http";
import { codexPack } from "../../../lib/studio/codex";
import { ranked } from "../../../lib/studio/generate";
import { portable } from "../../../lib/studio/production";
import { site, pages } from "../../../lib/studio/site";
import { z } from "zod";
import { fail, json, lean, state, text } from "../../../lib/studio/api/common";
import { intakeOp, leadOp } from "../../../lib/studio/api/leads";
import { outreachOp } from "../../../lib/studio/api/outreach";

export async function GET(r: Request) {
  if (!operator(r)) return deny(r);
  const q = new URL(r.url).searchParams,
    id = q.get("id");
  if (!id) return lean.run(q.has("lean"), () => state());
  try {
    const l = get(id),
      file = q.get("asset"),
      page = q.get("page");
    if (file)
      return response(new Uint8Array(readAsset(file, l.id)), "image/webp");
    if (page && pages.includes(page) && l.demo)
      return response(
        site(
          l.profile,
          l.demo,
          page,
          (k) => "/api/studio?id=" + id + "&page=" + k,
          l.demo.art ? "/api/studio?id=" + id + "&asset=" + l.demo.art : "",
        ),
      );
    if (q.has("zip") || q.has("codex")) {
      const pack = q.has("codex");
      const res = response(
        new Uint8Array(pack ? codexPack(l) : portable(l)),
        "application/zip",
      );
      res.headers.set(
        "Content-Disposition",
        pack
          ? 'attachment; filename="codex-brief.zip"'
          : 'attachment; filename="website.zip"',
      );
      return res;
    }
    return json(ranked(l.profile));
  } catch (e) {
    return fail(e);
  }
}
export async function POST(r: Request) {
  if (!operator(r)) return deny(r);
  try {
    localPost(r);
    const input = await limited(r, 6_000_000);
    const form = r.headers.get("content-type")?.startsWith("multipart")
      ? await input.formData()
      : null;
    const b: Record<string, unknown> = form
      ? Object.fromEntries(form)
      : await input.json();
    const op = text.parse(b.op);
    const who = principalOf(r);
    if (!who || !opAllowed(who.role, op)) return deny(r); // paid or destructive actions are owner-only
    return await lean.run(b.lean === true || b.lean === "true", async () => {
      const intake = await intakeOp(op, b);
      if (intake) return intake;
      const l = get(z.uuid().parse(b.id));
      if (l.version !== Number(b.version))
        throw Error("Record changed. Refresh before editing.");
      const done = (await outreachOp(op, l, b)) || (await leadOp(op, l, b));
      if (done instanceof Response) return done;
      if (!done) throw Error("Action unavailable");
      save(l);
      return state("Saved", l.id);
    });
  } catch (e) {
    return fail(e);
  }
}
