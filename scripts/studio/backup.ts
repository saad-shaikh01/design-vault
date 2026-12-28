/**
 * Scheduled backup for cron: `npm run studio:backup -- --keep 14`.
 * Takes a consistent snapshot (VACUUM INTO) into STUDIO_DIR/backups, checks it opens, then deletes the oldest
 * manual backups beyond --keep. Prints file names and counts only, never contents. Copy the folder off the
 * server too (see docs/studio-v3/DEPLOY.md): a backup on the same disk does not survive losing the disk.
 */
import { parseArgs } from "node:util";
import { closeDb } from "../../lib/studio/store";
import { createBackup, verifyBackup } from "../../lib/studio/backup/backup";
import { pruneBackups } from "../../lib/studio/backup/prune";

const { values } = parseArgs({ options: { keep: { type: "string", default: "14" } } });
try {
  const info = createBackup();
  const v = verifyBackup(info.name);
  if (!v.ok) throw Error(`new backup failed verification: ${v.error}`);
  const removed = pruneBackups(Number(values.keep));
  console.log(`Backup ${info.name} (${info.bytes} bytes) verified. Pruned ${removed.length} old backup(s).`);
} catch (e) {
  console.error(`Backup failed: ${e instanceof Error ? e.message : "unknown error"}`);
  process.exitCode = 1;
} finally {
  closeDb();
}
