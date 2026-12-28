import { readFileSync } from "node:fs";
import { operator } from "../../../../lib/studio/auth";
import { localPost } from "../../../../lib/studio/http";
import { fail, json } from "../../../../lib/studio/api/common";
import { backupDir, backupPath, createBackup, listBackups, verifyBackup } from "../../../../lib/studio/backup/backup";

const state = () => ({ backups: listBackups(), directory: backupDir() });

/** GET: list. GET ?download=<name>: the snapshot file (owner only, never cached). */
export async function GET(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    const name = new URL(r.url).searchParams.get("download");
    if (!name) return json(state());
    const file = backupPath(name);
    return new Response(readFileSync(file), {
      headers: {
        "Content-Type": "application/vnd.sqlite3",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return fail(e);
  }
}

/** POST {op:"create"} takes a snapshot; {op:"verify",name} checks a listed backup read-only. Restore is CLI only. */
export async function POST(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    localPost(r);
    const b = (await r.json().catch(() => ({}))) as { op?: string; name?: string };
    if (b.op === "create") {
      const info = createBackup();
      return json({ message: `Backup saved as ${info.name}`, created: info, ...state() });
    }
    if (b.op === "verify") {
      const v = verifyBackup(String(b.name ?? ""));
      return json({ message: v.ok ? "Backup is valid" : v.error, verification: v, ...state() });
    }
    throw Error("Action unavailable");
  } catch (e) {
    return fail(e);
  }
}
