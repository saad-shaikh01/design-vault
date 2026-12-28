import { unlinkSync } from "node:fs";
import { backupPath, listBackups } from "./backup";

/** Deletes the oldest manual backups beyond `keep`. Pre-restore backups are never pruned automatically. */
export function pruneBackups(keep: number) {
  if (!Number.isInteger(keep) || keep < 1) throw Error("keep must be a whole number of 1 or more");
  const manual = listBackups().filter((b) => b.kind === "manual"); // newest first
  const removed = manual.slice(keep).map((b) => b.name);
  for (const name of removed) unlinkSync(backupPath(name));
  return removed;
}
