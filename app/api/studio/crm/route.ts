import { operator } from "../../../../lib/studio/auth";
import { limited, localPost } from "../../../../lib/studio/http";
import { fail, json } from "../../../../lib/studio/api/common";
import { crmGet, crmOp, roiCsvFor } from "../../../../lib/studio/crm/api";

/** GET ?part=setup|tags|fields|calendar|tasks|roi|duplicates|merges (and ?part=roi&format=csv&group=source). */
export async function GET(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    const q = new URL(r.url).searchParams;
    if (q.get("part") === "roi" && q.get("format") === "csv")
      return new Response(roiCsvFor(q), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="sources-${q.get("group") ?? "source"}.csv"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    return json(crmGet(q.get("part") ?? "setup", q));
  } catch (e) {
    return fail(e);
  }
}

export async function POST(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    localPost(r);
    return json(crmOp(await (await limited(r, 50_000)).json()));
  } catch (e) {
    return fail(e);
  }
}
