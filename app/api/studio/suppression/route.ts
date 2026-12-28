import { operator } from "../../../../lib/studio/auth";
import { limited, localPost } from "../../../../lib/studio/http";
import { fail, json } from "../../../../lib/studio/api/common";
import { importSuppression, suppressionCsv } from "../../../../lib/studio/backup/suppression-csv";

/** GET ?format=csv exports the suppression list. */
export async function GET(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    return new Response(suppressionCsv(), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="suppression.csv"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return fail(e);
  }
}

/** POST {csv, dryRun?}: adds entries; it can never remove one. */
export async function POST(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    localPost(r);
    const b = await (await limited(r, 2_000_000)).json();
    if (typeof b?.csv !== "string") throw Error("Choose a CSV file");
    const report = importSuppression(b.csv, { dryRun: !!b.dryRun });
    return json({
      report,
      message: report.dryRun
        ? `Preview: ${report.added} would be added, ${report.updated} updated, ${report.skipped.length} skipped`
        : `Imported: ${report.added} added, ${report.updated} updated, ${report.skipped.length} skipped`,
    });
  } catch (e) {
    return fail(e);
  }
}
