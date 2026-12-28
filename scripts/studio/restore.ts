/**
 * Restore a Studio backup: `npm run studio:restore -- <backup file> --confirm`.
 * Never runs by itself. Stop the app and `npm run studio:worker` first. Without --confirm it only validates
 * the file and prints what would be restored. The current database is first saved as a pre-restore backup in
 * STUDIO_DIR/backups, so a restore can be undone with the same command. Contents are never printed.
 */
import { parseArgs } from "node:util";
import { restoreFrom, verifyFile, backupDir } from "../../lib/studio/backup/backup";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { confirm: { type: "boolean", default: false } } });
const file = positionals[0];
if (!file) {
  console.error("Usage: npm run studio:restore -- <backup file> [--confirm]");
  process.exit(2);
}
const v = verifyFile(file);
if (!v.ok) {
  console.error(`Cannot restore: ${v.error}`);
  process.exit(1);
}
const counts = Object.entries(v.counts).map(([k, n]) => `${k} ${n}`).join(", ");
console.log(`Backup is valid (schema ${v.schemaVersion}${v.needsUpgrade ? ", will be upgraded on the copy" : ""}): ${counts}`);
if (!values.confirm) {
  console.log("Nothing was changed. Add --confirm to replace the current database (a pre-restore backup is taken first).");
  process.exit(0);
}
try {
  const r = restoreFrom(file);
  console.log(`Restored. Previous database saved as ${r.preRestore.name || "(none, there was no database)"} in ${backupDir()}`);
} catch (e) {
  console.error(`Restore failed, the current database was not replaced: ${e instanceof Error ? e.message : "unknown error"}`);
  process.exit(1);
}
