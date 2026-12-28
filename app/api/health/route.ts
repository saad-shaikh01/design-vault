import { db } from "../../../lib/studio/store";
import { pendingMigrations, schemaVersion } from "../../../lib/studio/migrate";
import { workerActive } from "../../../lib/studio/backup/backup";

export const dynamic = "force-dynamic";
/**
 * Public liveness/readiness probe for the container healthcheck and uptime monitors. It touches the database
 * but returns no business data, paths, versions of dependencies, or error text.
 */
export function GET() {
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
  try {
    const d = db();
    d.prepare("SELECT 1").get();
    const schema = schemaVersion(d);
    return Response.json(
      { status: pendingMigrations(d).length === 0 ? "ok" : "degraded", schema, worker: workerActive(d) ? "active" : "idle" },
      { status: 200, headers },
    );
  } catch {
    return Response.json({ status: "error" }, { status: 503, headers });
  }
}
