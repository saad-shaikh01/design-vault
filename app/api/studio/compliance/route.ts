import { readFileSync } from "node:fs";
import { operator } from "../../../../lib/studio/auth";
import { limited, localPost } from "../../../../lib/studio/http";
import { fail, json } from "../../../../lib/studio/api/common";
import { checklistState, complianceOp, complianceState, leadView, searchLeads } from "../../../../lib/studio/compliance/api";
import { exportPath } from "../../../../lib/studio/compliance/export";

/** GET: state. ?q=name searches leads. ?lead=id one lead's consent and data-rights previews. ?sequence=id checklist. ?download=file an export. */
export async function GET(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    const q = new URL(r.url).searchParams;
    const file = q.get("download");
    if (file)
      // personal data: owner only, never cached, sent only to the signed-in owner of this local server
      return new Response(readFileSync(exportPath(file)), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${file}"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    if (q.get("q") !== null) return json({ results: searchLeads(q.get("q") ?? "") });
    if (q.get("lead")) return json(leadView(q.get("lead")!));
    if (q.get("sequence")) return json(checklistState(q.get("sequence")!));
    return json(complianceState());
  } catch (e) {
    return fail(e);
  }
}

export async function POST(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    localPost(r);
    const b = (await (await limited(r, 200_000)).json()) as Record<string, unknown>;
    return json(complianceOp(b));
  } catch (e) {
    return fail(e);
  }
}
