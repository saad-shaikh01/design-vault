import { randomUUID } from "node:crypto";
import { operator } from "../../../../lib/studio/auth";
import { localPost, limited } from "../../../../lib/studio/http";
import { db } from "../../../../lib/studio/store";
import { fail, json } from "../../../../lib/studio/api/common";
import { originOf } from "../../../../lib/studio/api/route";
import { bulk, move } from "../../../../lib/studio/api/bulk";
import {
  boardLeads,
  exportCsv,
  listLeads,
  matchingIds,
  parseQuery,
  savedViews,
  tagOptions,
  view,
} from "../../../../lib/studio/api/leads-list";

export async function GET(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    const q = new URL(r.url).searchParams;
    const qy = parseQuery(q);
    if (q.get("format") === "csv") {
      const ids = q.get("ids")?.split(",").filter(Boolean).slice(0, 10000);
      return new Response(exportCsv(qy, ids), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="leads.csv"',
          "Cache-Control": "private, no-store",
        },
      });
    }
    if (q.get("ids") === "all") return json({ ids: matchingIds(qy) });
    if (q.get("board")) {
      const limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 20));
      return json({
        ...boardLeads(qy, limit),
        views: savedViews(),
        tags: tagOptions(),
        facets: listLeads({ ...qy, page: 1, size: 25 }).facets,
      });
    }
    return json({ ...listLeads(qy), views: savedViews(), tags: tagOptions() });
  } catch (e) {
    return fail(e);
  }
}

/**
 * Saved views: {op:"saveView",name,query} and {op:"deleteView",id}.
 * Bulk: {op:"bulk",action,ids|query,...} and board moves {op:"move",moves}.
 */
export async function POST(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    localPost(r);
    const b = await (await limited(r, 150_000)).json();
    if (b.op === "bulk") return json(bulk(b, originOf(r)));
    if (b.op === "move") return json(move(b));
    if (b.op === "deleteView") {
      db().prepare("DELETE FROM saved_views WHERE id=?").run(String(b.id));
    } else if (b.op === "saveView") {
      const v = view.parse(b);
      db()
        .prepare("INSERT INTO saved_views(id,name,query) VALUES(?,?,?)")
        .run(randomUUID(), v.name, v.query);
    } else throw Error("Action unavailable");
    return json({ views: savedViews() });
  } catch (e) {
    return fail(e);
  }
}
