import { operator } from "../../../../lib/studio/auth";
import { fail, json } from "../../../../lib/studio/api/common";
import { analytics, analyticsCsv, GROUPS, parseRange, type Group } from "../../../../lib/studio/analytics/metrics";

/** GET ?range=7|30|90|all, optional &format=csv&part=funnel|sequence|template|industry|channel */
export async function GET(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    const q = new URL(r.url).searchParams;
    const a = analytics(parseRange(q.get("range")));
    if (q.get("format") === "csv") {
      const part = q.get("part") ?? "funnel";
      if (part !== "funnel" && !GROUPS.includes(part as Group)) throw Error("Unknown export");
      return new Response(analyticsCsv(a, part as "funnel" | Group), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="analytics-${part}-${a.range}.csv"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    return json(a);
  } catch (e) {
    return fail(e);
  }
}
